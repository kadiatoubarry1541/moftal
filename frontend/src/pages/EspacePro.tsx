import ReglesRetrait from "../components/ReglesRetrait";
import { trHors, localeDate } from "../i18n/traduction";
import { apercuFichier, apercuPhoto } from "../utils/apercuFichier";
import { TYPE_LABELS, nomSecteur } from "../utils/typesPro";
import { useTraduction } from "../i18n/traduction";
import { useState, useEffect, useRef, useCallback } from "react";
import BoutonRetour from "../components/BoutonRetour";
import ReglagesCreneaux from "../components/ReglagesCreneaux";
import PositionEtablissement from "../components/PositionEtablissement";
import { useNavigate, useParams } from "react-router-dom";
import PaymentModal from "../components/PaymentModal";
import { getSessionUser, isAdmin } from "../utils/auth";
import { ReçuTransaction, type DonneesReçu } from "../components/ReçuTransaction";
import DynamicAppManifest from "../components/DynamicAppManifest";
import InstallAppButton from "../components/InstallAppButton";
import { AddPersonModal } from "../components/AddPersonModal";
import { normaliserLogo } from "../utils/logoImage";
import LogoEtablissement from "../components/LogoEtablissement";
import AccueilAppGestion from "../components/AccueilAppGestion";
import AdminCarteFormule from "../components/AdminCarteFormule";
import { getTypeInfo } from "../components/espaceProTypes";
import { libellesServices } from "../utils/libellesServices";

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
  /** Services (texte) ; pour un restaurant, les plats du menu */
  services: (string | MenuItem)[];
  specialties: string[];
  status: string;
  ownerNumeroH: string;
  subscriptionStatus?: "never_paid" | "active" | "overdue" | "blocked";
  subscriptionValidUntil?: string | null;
  /** Inscrit avant le lancement : seul l'admin peut suspendre ce compte */
  isTrial?: boolean;
  photo?: string | null;
  // Calculé par le serveur : false = formule Visibilité + Rendez-vous (Gestion Interne non payée)
  hasGestionInterne?: boolean;
  planType?: "visibility" | "full" | null;
  tenant_code?: string | null;
  gestionInterneValidUntil?: string | null;
  abonnementAJour?: boolean;
  // Position de l'établissement (vue du propriétaire seulement)
  latitude?: number | null;
  longitude?: number | null;
  repere?: string | null;
  photoFacade?: string | null;
  positionAVerifier?: boolean;
}

interface MenuItem {
  name: string;
  price: string;
  category: string;
  description: string;
}

interface Appointment {
  id: string;
  patientNumeroH: string;
  patientName: string;
  type: "written" | "video";
  appointmentDate: string;
  appointmentTime: string;
  service: string;
  videoUrl: string | null;
  status: string;
  responseMessage: string | null;
  responseVideoUrl: string | null;
  created_at: string;
}

type TabType = "pending" | "history" | "profile" | "menu" | "cours" | "retrait" | "membres" | "vitrine";
type HistoryFilter = "all" | "accepted" | "rejected";

/* =============================================
   MAPPING TYPE PROFESSIONNEL → SERVICE
   ============================================= */
const TYPE_TO_SERVICE: Record<string, string> = {
  clinic:           "sante",
  health_worker:    "sante",
  enterprise:       "activite",
  school:           "education",
  scientist:        "science",
  ngo:              "solidarite",
  security_agency:  "securite",
  supplier:         "echanges",
  vendor:           "echanges",
  producer:         "echanges",
  broker:           "immobilier",
  journalist:       "echanges",
  restaurant:       "restauration",
  transport:        "transport",
  beauty:           "beaute",
  artisan:          "artisanat",
  mairie:           "mairie",
  madrasa:          "education",
  mosque:           "solidarite",
  commerce:         "echanges",
  lawyer:           "juridique",
  legal_advisor:    "juridique",
};

/* =============================================
   CONFIG VISUELLE PAR SERVICE
   ============================================= */
interface ServiceCfg {
  label: string;
  icon: string;
  bgGradient: string;
  accentBorder: string;
  lightBg: string;
  darkBg: string;
  textAccent: string;
  badgeBg: string;
  btnPrimary: string;
  statCardBg: string;
  tabActive: string;
  ringColor: string;
  welcomeMsg: string;
}

const SERVICE_CONFIG: Record<string, ServiceCfg> = {
  sante: {
    label: "Santé",
    icon: "🏥",
    bgGradient: "from-emerald-600 to-teal-700",
    accentBorder: "border-emerald-500",
    lightBg: "bg-emerald-50",
    darkBg: "dark:bg-emerald-900/20",
    textAccent: "text-emerald-600 dark:text-emerald-400",
    badgeBg: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
    btnPrimary: "bg-emerald-600 hover:bg-emerald-700",
    statCardBg: "bg-emerald-500/20",
    tabActive: "border-emerald-500 text-emerald-600 dark:text-emerald-400",
    ringColor: "ring-emerald-200 dark:ring-emerald-800",
    welcomeMsg: "Gérez vos consultations et rendez-vous médicaux",
  },
  activite: {
    label: "Activité",
    icon: "🏢",
    bgGradient: "from-amber-500 to-orange-600",
    accentBorder: "border-amber-500",
    lightBg: "bg-amber-50",
    darkBg: "dark:bg-amber-900/20",
    textAccent: "text-amber-600 dark:text-amber-400",
    badgeBg: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
    btnPrimary: "bg-amber-500 hover:bg-amber-600",
    statCardBg: "bg-amber-500/20",
    tabActive: "border-amber-500 text-amber-600 dark:text-amber-400",
    ringColor: "ring-amber-200 dark:ring-amber-800",
    welcomeMsg: "Gérez vos activités professionnelles et formations",
  },
  science: {
    label: "Science",
    icon: "🔬",
    bgGradient: "from-indigo-600 to-purple-700",
    accentBorder: "border-indigo-500",
    lightBg: "bg-indigo-50",
    darkBg: "dark:bg-indigo-900/20",
    textAccent: "text-indigo-600 dark:text-indigo-400",
    badgeBg: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300",
    btnPrimary: "bg-indigo-600 hover:bg-indigo-700",
    statCardBg: "bg-indigo-500/20",
    tabActive: "border-indigo-500 text-indigo-600 dark:text-indigo-400",
    ringColor: "ring-indigo-200 dark:ring-indigo-800",
    welcomeMsg: "Gérez vos travaux scientifiques et collaborations",
  },
  solidarite: {
    label: "Solidarité",
    icon: "🤝",
    bgGradient: "from-rose-500 to-pink-600",
    accentBorder: "border-rose-500",
    lightBg: "bg-rose-50",
    darkBg: "dark:bg-rose-900/20",
    textAccent: "text-rose-600 dark:text-rose-400",
    badgeBg: "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300",
    btnPrimary: "bg-rose-600 hover:bg-rose-700",
    statCardBg: "bg-rose-500/20",
    tabActive: "border-rose-500 text-rose-600 dark:text-rose-400",
    ringColor: "ring-rose-200 dark:ring-rose-800",
    welcomeMsg: "Gérez vos projets humanitaires et actions solidaires",
  },
  securite: {
    label: "Sécurité",
    icon: "🛡️",
    bgGradient: "from-slate-700 to-blue-900",
    accentBorder: "border-slate-600",
    lightBg: "bg-slate-100",
    darkBg: "dark:bg-slate-800/40",
    textAccent: "text-slate-700 dark:text-slate-300",
    badgeBg: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300",
    btnPrimary: "bg-slate-700 hover:bg-slate-800",
    statCardBg: "bg-white/20",
    tabActive: "border-slate-600 text-slate-700 dark:text-slate-300",
    ringColor: "ring-slate-300 dark:ring-slate-600",
    welcomeMsg: "Gérez vos missions de sécurité et interventions",
  },
  echanges: {
    label: "Échanges",
    icon: "🛒",
    bgGradient: "from-cyan-500 to-blue-600",
    accentBorder: "border-cyan-500",
    lightBg: "bg-cyan-50",
    darkBg: "dark:bg-cyan-900/20",
    textAccent: "text-cyan-600 dark:text-cyan-400",
    badgeBg: "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300",
    btnPrimary: "bg-cyan-600 hover:bg-cyan-700",
    statCardBg: "bg-cyan-500/20",
    tabActive: "border-cyan-500 text-cyan-600 dark:text-cyan-400",
    ringColor: "ring-cyan-200 dark:ring-cyan-800",
    welcomeMsg: "Gérez vos échanges et communications",
  },
  restauration: {
    label: "Restauration",
    icon: "🍽️",
    bgGradient: "from-orange-500 to-amber-600",
    accentBorder: "border-orange-500",
    lightBg: "bg-orange-50",
    darkBg: "dark:bg-orange-900/20",
    textAccent: "text-orange-600 dark:text-orange-400",
    badgeBg: "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
    btnPrimary: "bg-orange-500 hover:bg-orange-600",
    statCardBg: "bg-orange-500/20",
    tabActive: "border-orange-500 text-orange-600 dark:text-orange-400",
    ringColor: "ring-orange-200 dark:ring-orange-800",
    welcomeMsg: "Gérez votre restaurant et publiez votre menu",
  },
  education: {
    label: "Éducation",
    icon: "🎓",
    bgGradient: "from-blue-600 to-indigo-700",
    accentBorder: "border-blue-500",
    lightBg: "bg-blue-50",
    darkBg: "dark:bg-blue-900/20",
    textAccent: "text-blue-600 dark:text-blue-400",
    badgeBg: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
    btnPrimary: "bg-blue-600 hover:bg-blue-700",
    statCardBg: "bg-blue-500/20",
    tabActive: "border-blue-500 text-blue-600 dark:text-blue-400",
    ringColor: "ring-blue-200 dark:ring-blue-800",
    welcomeMsg: "Gérez vos cours, étudiants et publications pédagogiques",
  },
  immobilier: {
    label: "Immobilier & Location",
    icon: "🏘️",
    bgGradient: "from-lime-600 to-green-700",
    accentBorder: "border-lime-500",
    lightBg: "bg-lime-50",
    darkBg: "dark:bg-lime-900/20",
    textAccent: "text-lime-700 dark:text-lime-400",
    badgeBg: "bg-lime-100 text-lime-700 dark:bg-lime-900/40 dark:text-lime-300",
    btnPrimary: "bg-lime-600 hover:bg-lime-700",
    statCardBg: "bg-lime-500/20",
    tabActive: "border-lime-600 text-lime-700 dark:text-lime-400",
    ringColor: "ring-lime-200 dark:ring-lime-800",
    welcomeMsg: "Gérez vos mandats immobiliers et demandes de visite",
  },
  transport: {
    label: "Transport & Livraison",
    icon: "🚗",
    bgGradient: "from-blue-500 to-indigo-600",
    accentBorder: "border-blue-400",
    lightBg: "bg-blue-50",
    darkBg: "dark:bg-blue-900/20",
    textAccent: "text-blue-600 dark:text-blue-400",
    badgeBg: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
    btnPrimary: "bg-blue-500 hover:bg-blue-600",
    statCardBg: "bg-blue-500/20",
    tabActive: "border-blue-500 text-blue-600 dark:text-blue-400",
    ringColor: "ring-blue-200 dark:ring-blue-800",
    welcomeMsg: "Gérez vos courses, livraisons et disponibilités",
  },
  beaute: {
    label: "Beauté & Bien-être",
    icon: "💈",
    bgGradient: "from-fuchsia-500 to-purple-600",
    accentBorder: "border-fuchsia-500",
    lightBg: "bg-fuchsia-50",
    darkBg: "dark:bg-fuchsia-900/20",
    textAccent: "text-fuchsia-600 dark:text-fuchsia-400",
    badgeBg: "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/40 dark:text-fuchsia-300",
    btnPrimary: "bg-fuchsia-500 hover:bg-fuchsia-600",
    statCardBg: "bg-fuchsia-500/20",
    tabActive: "border-fuchsia-500 text-fuchsia-600 dark:text-fuchsia-400",
    ringColor: "ring-fuchsia-200 dark:ring-fuchsia-800",
    welcomeMsg: "Gérez vos rendez-vous beauté et soins",
  },
  juridique: {
    label: "Juridique",
    icon: "⚖️",
    bgGradient: "from-red-900 to-amber-700",
    accentBorder: "border-red-800",
    lightBg: "bg-red-50",
    darkBg: "dark:bg-red-900/20",
    textAccent: "text-red-800 dark:text-red-300",
    badgeBg: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200",
    btnPrimary: "bg-red-800 hover:bg-red-900",
    statCardBg: "bg-red-800/20",
    tabActive: "border-red-800 text-red-800 dark:text-red-300",
    ringColor: "ring-red-200 dark:ring-red-800",
    welcomeMsg: "Gérez vos demandes de rendez-vous de consultation",
  },
  artisanat: {
    label: "Artisanat & Services",
    icon: "🔧",
    bgGradient: "from-stone-600 to-amber-700",
    accentBorder: "border-stone-500",
    lightBg: "bg-stone-50",
    darkBg: "dark:bg-stone-900/20",
    textAccent: "text-stone-600 dark:text-stone-400",
    badgeBg: "bg-stone-100 text-stone-700 dark:bg-stone-900/40 dark:text-stone-300",
    btnPrimary: "bg-stone-600 hover:bg-stone-700",
    statCardBg: "bg-stone-500/20",
    tabActive: "border-stone-500 text-stone-600 dark:text-stone-400",
    ringColor: "ring-stone-200 dark:ring-stone-700",
    welcomeMsg: "Gérez vos interventions et demandes de service",
  },
  mairie: {
    label: "Mairie · État Civil",
    icon: "🏛️",
    bgGradient: "from-blue-800 to-blue-600",
    accentBorder: "border-blue-700",
    lightBg: "bg-blue-50",
    darkBg: "dark:bg-blue-900/20",
    textAccent: "text-blue-700 dark:text-blue-400",
    badgeBg: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300",
    btnPrimary: "bg-blue-700 hover:bg-blue-800",
    statCardBg: "bg-blue-700/20",
    tabActive: "border-blue-700 text-blue-700 dark:text-blue-400",
    ringColor: "ring-blue-200 dark:ring-blue-800",
    welcomeMsg: "Gérez les demandes de rendez-vous et actes d'état civil",
  },
};

/* =============================================
   COULEUR DE THÈME PAR SERVICE (icône PWA installée)
   ============================================= */
const SERVICE_MANIFEST_COLOR: Record<string, string> = {
  sante: "#1a8f1a",
  activite: "#f59e0b",
  science: "#4f46e5",
  solidarite: "#f43f5e",
  securite: "#334155",
  echanges: "#06b6d4",
  restauration: "#f97316",
  education: "#2563eb",
  immobilier: "#65a30d",
  transport: "#3b82f6",
  beaute: "#d946ef",
  juridique: "#7f1d1d",
  artisanat: "#57534e",
  mairie: "#1e40af",
};

/* =============================================
   CARNET D'ACCÈS — libellés par type de compte pro
   ============================================= */
const MEMBER_LABELS: Record<string, { tab: string; empty: string; defaultRole: string }> = {
  school:        { tab: "Élèves & parents", empty: "Aucun élève ni parent ajouté pour l'instant.", defaultRole: "eleve" },
  madrasa:       { tab: "Apprenants",       empty: "Aucun apprenant ajouté pour l'instant.",        defaultRole: "apprenant" },
  clinic:        { tab: "Patients",         empty: "Aucun patient ajouté pour l'instant.",          defaultRole: "patient" },
  health_worker: { tab: "Patients",         empty: "Aucun patient ajouté pour l'instant.",          defaultRole: "patient" },
  mosque:        { tab: "Fidèles",          empty: "Aucun fidèle ajouté pour l'instant.",           defaultRole: "fidele" },
  ngo:           { tab: "Membres",          empty: "Aucun membre ajouté pour l'instant.",           defaultRole: "membre" },
  reseau:        { tab: "Membres",          empty: "Aucun membre ajouté pour l'instant.",           defaultRole: "membre" },
  journalist:    { tab: "Abonnés",          empty: "Aucun abonné ajouté pour l'instant.",           defaultRole: "abonne" },
  scientist:     { tab: "Collaborateurs",   empty: "Aucun collaborateur ajouté pour l'instant.",    defaultRole: "collaborateur" },
  mairie:        { tab: "Administrés",      empty: "Aucun administré ajouté pour l'instant.",       defaultRole: "administre" },
};
const DEFAULT_MEMBER_LABEL = { tab: "Clients", empty: "Aucun client ajouté pour l'instant.", defaultRole: "client" };

const ROLE_DISPLAY: Record<string, string> = {
  eleve: "🎓 Élève",
  parent: "👨‍👩‍👧 Parent",
  apprenant: "🎓 Apprenant",
  patient: "🩺 Patient",
  fidele: "🕌 Fidèle",
  membre: "🤝 Membre",
  abonne: "📰 Abonné",
  collaborateur: "🔬 Collaborateur",
  administre: "🏛️ Administré",
  client: "🧑 Client",
};

import { config } from "../config/api";
import { CommandesRecues } from "../components/CommanderProduit";
import type { DemandeRetrait } from "../types/moftalPay";
import type { MembrePro, PublicationPro } from "../types/pro";
import type { UserData } from "../utils/auth";

const API = (config.API_BASE_URL || "").replace(/\/api\/?$/, "") || (import.meta.env.VITE_API_URL || "");

/* ============================================================
   PAYWALL VISIBILITÉ + RENDEZ-VOUS
   Niveau 1 — profil public + gestion des rendez-vous
   ============================================================ */
function SubscriptionPaymentWall({
  account,
  userData: _userData,
  onSuccess,
}: {
  account: ProAccount;
  userData: UserData | null;
  onSuccess: () => void;
}) {
  const { tr } = useTraduction()
  const navigate = useNavigate();
  const token = localStorage.getItem("token");

  const [prix, setPrix] = useState<{ visibilite: Record<string, number>; gestionInterne: Record<string, number> } | null>(null);
  const [periodeChoisie, setPeriodeChoisie] = useState<"mois" | "troisMois" | "an">("mois");
  const [showPayment, setShowPayment] = useState(false);
  const [regul, setRegul] = useState<{ moisDus: number; montant: number } | null>(null);
  const [showRegulPayment, setShowRegulPayment] = useState(false);

  const isOverdue   = account.subscriptionStatus === "overdue" || account.abonnementAJour === false;
  const isNeverPaid = account.subscriptionStatus === "never_paid";
  const isBlocked   = account.subscriptionStatus === "blocked";

  useEffect(() => {
    if (isBlocked) return;
    fetch(`${API}/api/payment/prix-compte-pro?proId=${account.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.json())
      .then(d => { if (d.success) setPrix(d); })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [account.id, isBlocked]);

  useEffect(() => {
    if (!isBlocked) return;
    fetch(`${API}/api/payment/prix-regularisation?proId=${account.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.json())
      .then(d => { if (d.success && d.bloque) setRegul({ moisDus: d.moisDus, montant: d.montant }); })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [account.id, isBlocked]);

  if (isBlocked) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center px-4 py-8">
        <div className="max-w-lg w-full bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-red-200 dark:border-red-800 p-6 text-center">
          <div className="text-5xl mb-2">⛔</div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-1">{tr("Compte bloqué par l'administration")}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
            {regul && !regul.moisDus
              ? tr("Vous n'avez rien à payer : contactez l'administrateur de Moftal pour le rouvrir.")
              : tr("Tous les mois impayés doivent être réglés pour débloquer votre compte.")}
          </p>
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-800 rounded-xl p-4 mb-4">
            {regul ? (
              <p className="text-lg font-bold text-red-700 dark:text-red-300">
                {regul.moisDus ? tr("{n} mois impayé(s) — {montant} GNF", { n: regul.moisDus, montant: regul.montant.toLocaleString("fr-GN") }) : tr("Rien à payer")}
              </p>
            ) : (
              <p className="text-sm text-gray-400 animate-pulse">{tr("Calcul du montant à régler...")}</p>
            )}
          </div>
          <button
            onClick={() => setShowRegulPayment(true)}
            disabled={!regul?.moisDus}
            className="w-full py-3 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-colors mb-2"
          >
            {tr("💳 Payer et débloquer")}
          </button>
          <button
            onClick={() => navigate("/mes-comptes-pro")}
            className="w-full py-2 text-sm text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 text-center whitespace-nowrap shrink-0"
          >
            {tr("← Retour à mes comptes")}
          </button>
        </div>

        {showRegulPayment && regul && (
          <PaymentModal
            isOpen={showRegulPayment}
            onClose={() => setShowRegulPayment(false)}
            onSuccess={() => { setShowRegulPayment(false); onSuccess(); }}
            amount={regul.montant}
            currency="GNF"
            purpose="regularisation"
            relatedId={account.id}
            description={`Régularisation — ${regul.moisDus} mois impayé${regul.moisDus > 1 ? "s" : ""} — ${account.name}`}
          />
        )}
      </div>
    );
  }

  const PERIODES: { key: "mois" | "troisMois" | "an"; label: string; sub: string; badge?: string }[] = [
    { key: "mois",      label: "Mensuel",  sub: "Renouvelable chaque mois" },
    { key: "troisMois", label: "3 mois",   sub: "Renouvelable tous les 3 mois" },
    { key: "an",        label: "Annuel",   sub: "2 mois offerts",           badge: "2 mois offerts" },
  ];

  // Le mur renouvelle la formule du compte : Visibilité + Rendez-vous, ou
  // Visibilité + Gestion Interne (jamais la Visibilité, moins chère, pour un
  // compte en formule complète)
  const formuleComplete = account.planType !== "visibility";
  const PURPOSE_MAP: Record<string, string> = formuleComplete
    ? { mois: "gestion_mois", troisMois: "gestion_3mois", an: "gestion_an" }
    : { mois: "visibilite_mois", troisMois: "visibilite_3mois", an: "visibilite_an" };
  const prixFormule = (k: "mois" | "troisMois" | "an") => (formuleComplete ? prix?.gestionInterne[k] : prix?.visibilite[k]) ?? 0;

  const montantChoisi = prixFormule(periodeChoisie);
  const purposeChoisi = PURPOSE_MAP[periodeChoisie];
  const descChoisi    = `${formuleComplete ? "Gestion Interne" : "Visibilité"} ${PERIODES.find(p => p.key === periodeChoisie)?.label} — ${account.name}`;

  const FEATURES_VISIBILITE = [
    "Profil public visible dans les recherches de la plateforme",
    "Réception des demandes de rendez-vous des utilisateurs",
    "Accepter, refuser et gérer vos rendez-vous",
    "Vitrine publique avec vos services et coordonnées",
    "Notifications en temps réel",
  ];

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center px-4 py-8">
      <div className="max-w-lg w-full space-y-4">

        {/* ── Carte Visibilité ── */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-blue-200 dark:border-blue-700 p-6">
          <div className="text-center mb-4">
            <div className="text-5xl mb-2">{isOverdue ? "⏰" : "👁️"}</div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-1">
              {formuleComplete
                ? (isOverdue ? tr("Renouveler votre Gestion Interne") : tr("Activer votre Gestion Interne"))
                : (isOverdue ? tr("Renouveler votre Visibilité") : tr("Activer votre Visibilité"))}
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {isNeverPaid
                ? tr("Votre compte est approuvé. Choisissez une formule pour être visible et recevoir des rendez-vous.")
                : tr("Votre abonnement est terminé. Votre compte reste visible et reçoit toujours des demandes : réglez pour les voir et retrouver vos données. Tout est gardé.")}
            </p>
          </div>

          {/* Ce que comprend la Visibilité */}
          <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-800 rounded-xl p-3 mb-4">
            <p className="text-xs font-bold text-blue-700 dark:text-blue-300 mb-2 uppercase tracking-wide">{formuleComplete ? tr("Visibilité + Gestion Interne") : tr("Visibilité + Rendez-vous")}</p>
            <div className="space-y-1.5">
              {(formuleComplete
                ? [...FEATURES_VISIBILITE, "Gestion interne complète de l'établissement", "Votre application, avec votre logo", "Moftal Pay"]
                : FEATURES_VISIBILITE).map(f => (
                <div key={f} className="flex items-start gap-2 text-xs text-gray-700 dark:text-gray-300">
                  <span className="text-blue-500 mt-0.5 flex-shrink-0">✓</span>
                  <span>{tr(f)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Sélection de période */}
          {prix ? (
            <div className="space-y-2 mb-4">
              {PERIODES.map(opt => (
                <button
                  key={opt.key}
                  onClick={() => setPeriodeChoisie(opt.key)}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border-2 transition-all text-left ${
                    periodeChoisie === opt.key
                      ? "border-blue-500 bg-blue-50 dark:bg-blue-900/20"
                      : "border-gray-200 dark:border-gray-600 hover:border-blue-300 dark:hover:border-blue-500"
                  }`}
                >
                  <div>
                    <span className="font-bold text-sm text-gray-900 dark:text-gray-100">{tr(opt.label)}</span>
                    <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">{tr(opt.sub)}</span>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {opt.badge && (
                      <span className="text-[10px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-bold hidden sm:inline">
                        {opt.badge}
                      </span>
                    )}
                    <span className={`font-bold text-sm ${periodeChoisie === opt.key ? "text-blue-600 dark:text-blue-400" : "text-gray-700 dark:text-gray-300"}`}>
                      {prixFormule(opt.key).toLocaleString("fr-GN")} GNF
                    </span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="text-center py-6 text-gray-400 text-sm animate-pulse">{tr("Chargement des prix...")}</div>
          )}

          <button
            onClick={() => setShowPayment(true)}
            disabled={!prix || montantChoisi === 0}
            className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-colors mb-2"
          >
            {tr("💳 Payer")}{" "}{montantChoisi > 0 ? `${montantChoisi.toLocaleString("fr-GN")} GNF` : "..."}
          </button>
          <p className="text-xs text-gray-400 text-center mb-3">{tr("Mobile money · Carte bancaire")}</p>

          <button
            onClick={() => navigate("/mes-comptes-pro")}
            className="w-full py-2 text-sm text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 text-center whitespace-nowrap shrink-0"
          >
            {tr("← Retour à mes comptes")}
          </button>
        </div>

        {/* ── Upgrade vers Gestion Interne (formule Visibilité seulement) ── */}
        {prix && !formuleComplete && (
          <div className="rounded-2xl overflow-hidden shadow-md">
            <div className="bg-gradient-to-br from-green-700 to-green-900 p-5 text-white">
              <div className="flex items-start gap-3 mb-3">
                <span className="text-3xl flex-shrink-0">⚡</span>
                <div>
                  <p className="font-bold text-base leading-tight">{tr("Gestion Interne — Service Complet")}</p>
                  <p className="text-green-200 text-xs mt-0.5">
                    {tr("Inclut tout ce que donne la Visibilité")}{" "}<span className="text-white font-bold">+</span>{" "}{tr("la gestion complète de votre établissement")}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 mb-3">
                {PERIODES.map(opt => (
                  <div key={opt.key} className="bg-white/10 rounded-xl p-2 text-center">
                    <div className="text-xs text-green-200 mb-0.5">{tr(opt.label)}</div>
                    <div className="font-bold text-sm">{(prix.gestionInterne[opt.key] || 0).toLocaleString("fr-GN")}</div>
                    <div className="text-[10px] text-green-300">GNF</div>
                  </div>
                ))}
              </div>
            </div>
            <button
              onClick={() => navigate("/mes-comptes-pro")}
              className="w-full py-3 bg-white text-green-800 font-bold text-sm hover:bg-green-50 transition-colors text-center"
            >
              {tr("Choisir la Gestion Interne →")}
            </button>
          </div>
        )}
      </div>

      {showPayment && prix && (
        <PaymentModal
          isOpen={showPayment}
          onClose={() => setShowPayment(false)}
          onSuccess={() => { setShowPayment(false); onSuccess(); }}
          amount={montantChoisi}
          currency="GNF"
          purpose={purposeChoisi}
          relatedId={account.id}
          description={descChoisi}
        />
      )}
    </div>
  );
}

/* ============================================================ */
export default function EspacePro() {
  const { tr } = useTraduction()
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [account, setAccount]           = useState<ProAccount | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [tab, setTab]                   = useState<TabType>("pending");
  // Abonnement non payé (formule Visibilité) : le pro choisit d'ouvrir le paiement
  const [voirPaiementAbonnement, setVoirPaiementAbonnement] = useState(false);
  // Abonnement non payé : nombre de demandes en attente (sans leur contenu)
  const [demandesVerrouillees, setDemandesVerrouillees] = useState(0);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const [loading, setLoading]           = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Rejet
  const [rejectId, setRejectId]         = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Logo
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoSuccess, setLogoSuccess]     = useState(false);
  // Logo enregistré dans un format que le navigateur ne sait pas afficher (ex. HEIC)

  // Lien client à partager
  const [clientLinkCopied, setClientLinkCopied] = useState(false);
  const copyClientLink = () => {
    if (!account) return;
    const link = `${window.location.origin}/installer-app/${account.id}`;
    navigator.clipboard.writeText(link).then(() => {
      setClientLinkCopied(true);
      setTimeout(() => setClientLinkCopied(false), 2500);
    });
  };

  // Menu restaurant
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [showAddMenuItem, setShowAddMenuItem] = useState(false);
  const [newMenuItem, setNewMenuItem] = useState<MenuItem>({ name: '', price: '', category: 'Plat', description: '' });
  const [menuSaving, setMenuSaving] = useState(false);
  const [menuTab, setMenuTab] = useState<string>('Tous');

  // Retrait professionnel
  const [retraitMontant, setRetraitMontant]             = useState('');
  const [retraitMotif, setRetraitMotif]                 = useState('');
  const [retraitCoord, setRetraitCoord]                 = useState('');
  const [retraitLoading, setRetraitLoading]             = useState(false);
  const [retraitMsg, setRetraitMsg]                     = useState('');
  const [mesDemandes, setMesDemandes]                   = useState<DemandeRetrait[]>([]);
  const [loadingDemandes, setLoadingDemandes]           = useState(false);
  const [retraitReçu, setRetraitReçu]                   = useState<Omit<DonneesReçu, "type"> | null>(null);

  // Cours école / prof
  const [showPublishCourse, setShowPublishCourse] = useState(false);
  const [newCourseData, setNewCourseData] = useState({ title: '', description: '', type: 'audio' as 'audio' | 'video' | 'ecrit', category: '', mediaFile: null as File | null });
  const [courseSaving, setCourseSaving] = useState(false);
  const [newStudentId, setNewStudentId] = useState('');
  const [linkedStudents, setLinkedStudents] = useState<string[]>([]);

  // Carnet d'accès (membres liés)
  const [members, setMembers]           = useState<MembrePro[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [showAddMember, setShowAddMember]   = useState(false);
  const [addMemberRole, setAddMemberRole]   = useState('client');
  const [memberMsg, setMemberMsg]           = useState('');

  // ── Ma Vitrine ───────────────────────────────────────────────────────────
  const [vitrineInfo, setVitrineInfo] = useState({ name: '', description: '', address: '', city: '', country: '', phone: '', email: '' });
  const [vitrineSaving, setVitrineSaving]   = useState(false);
  const [vitrineSuccess, setVitrineSuccess] = useState('');

  const [editServices, setEditServices]       = useState<string[]>([]);
  const [editSpecialties, setEditSpecialties] = useState<string[]>([]);
  const [newService, setNewService]           = useState('');
  const [newSpecialty, setNewSpecialty]       = useState('');
  const [servicesSaving, setServicesSaving]   = useState(false);
  const [servicesSuccess, setServicesSuccess] = useState(false);

  const [publications, setPublications]   = useState<PublicationPro[]>([]);
  const [pubsLoading, setPubsLoading]     = useState(false);
  const [showAddPub, setShowAddPub]       = useState(false);
  const [pubSaving, setPubSaving]         = useState(false);
  const [pubSuccess, setPubSuccess]       = useState(false);
  const [newPub, setNewPub] = useState({ type: 'annonce', titre: '', contenu: '', prix: '', disponible: true, image: null as string | null, video: null as string | null });
  const [pubVideoLoading, setPubVideoLoading] = useState(false);

  // Vidéo réponse — file input (compatible tous appareils)
  const [responseVideoId, setResponseVideoId] = useState<string | null>(null);
  const [videoSent, setVideoSent]             = useState(false);
  const [proVideoFile, setProVideoFile]       = useState<File | null>(null);
  const [proVideoPreview, setProVideoPreview] = useState<string | null>(null);
  const proCaptureRef = useRef<HTMLInputElement>(null);
  const proGalleryRef = useRef<HTMLInputElement>(null);
  const currentAptIdRef = useRef<string | null>(null);

  const token = localStorage.getItem("token");

  // Si pas de token → rediriger vers login en mémorisant la page cible
  useEffect(() => {
    if (!token) {
      navigate("/login", { replace: true, state: { from: `/espace-pro/${id}` } });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lire les données utilisateur pour le paiement
  const userData = (() => {
    try { const s = localStorage.getItem('session_user'); return s ? JSON.parse(s).userData : null; } catch { return null; }
  })();

  /* ---- Déduction du service ---- */
  const serviceKey = account ? (TYPE_TO_SERVICE[account.type] || "activite") : "activite";
  const svc        = SERVICE_CONFIG[serviceKey];
  const typeInfo   = account ? (TYPE_LABELS[account.type] || { label: account.type, icon: "📄" }) : { label: "", icon: "📄" };
  const memberLabel = account ? (MEMBER_LABELS[account.type] || DEFAULT_MEMBER_LABEL) : DEFAULT_MEMBER_LABEL;

  /* ---- Chargement initial ---- */
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  useEffect(() => { loadAccount(); }, [id]);
  // Formule complète, dans SON application (installée, ou sur gestions.moftal.com) :
  // l'application s'ouvre toujours sur la GESTION INTERNE complète, jamais sur
  // cette page (qui ressemble à la formule Visibilité). Corrige aussi les
  // applications déjà installées dont le démarrage pointait ici.
  // ?rdv=1 : ouverte exprès depuis la gestion pour les demandes de rendez-vous.
  useEffect(() => {
    if (!account) return;
    const me = getSessionUser();
    const estProprietaire = !!me && me.numeroH === account.ownerNumeroH;
    const enModeApp = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const dansApp = enModeApp || window.location.hostname.startsWith("gestions.");
    const depuisGestion = new URLSearchParams(window.location.search).get("rdv") === "1";
    const complete = account.status === "approved" && account.planType !== "visibility"
      && (account.hasGestionInterne ?? true);
    if (!estProprietaire || !dansApp || depuisGestion || !complete) return;
    const chemin = getTypeInfo(account.type).path;
    if (account.tenant_code) { navigate(`/${chemin}/${account.tenant_code}`, { replace: true }); return; }
    fetch(`${API}/api/professionals/${account.id}/ensure-tenant`, { method: "POST", headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => { if (d.success && d.tenantCode) navigate(`/${chemin}/${d.tenantCode}`, { replace: true }); })
      .catch(() => { /* reste sur cette page : rien n'est perdu */ });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [account?.id]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  useEffect(() => { if (tab === 'retrait' && account) loadMesDemandes(); }, [tab, account?.id]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  useEffect(() => { if (tab === 'membres' && account) loadMembers(); }, [tab, account?.id]);
  useEffect(() => {
    if (tab === 'vitrine' && account) {
      setVitrineInfo({ name: account.name || '', description: account.description || '', address: account.address || '', city: account.city || '', country: account.country || '', phone: account.phone || '', email: account.email || '' });
      setEditServices(Array.isArray(account.services) ? account.services.filter((s): s is string => typeof s === 'string') : []);
      setEditSpecialties(Array.isArray(account.specialties) ? account.specialties : []);
      loadPublications(account.id);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tab, account?.id]);

  const loadAccount = async () => {
    setLoading(true);
    try {
      const res  = await fetch(`${API}/api/professionals/detail/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        setAccount(data.account);
        loadMenuItems(data.account);
        await loadAppointments(data.account.id);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const loadMembers = async () => {
    if (!account) return;
    setMembersLoading(true);
    try {
      const res = await fetch(`${API}/api/pro-members/${account.id}/members`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) setMembers(data.members || []);
    } catch { /* ignore */ } finally {
      setMembersLoading(false);
    }
  };

  const addMember = async (numeroH: string, role: string) => {
    if (!account) return;
    setMemberMsg('');
    try {
      const res = await fetch(`${API}/api/pro-members/${account.id}/members`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ numeroH, role }),
      });
      const data = await res.json();
      if (data.success) {
        setShowAddMember(false);
        loadMembers();
      } else {
        setMemberMsg(trHors(data.message || "Impossible d'ajouter cette personne."));
      }
    } catch {
      setMemberMsg(trHors('Erreur réseau. Vérifiez votre connexion.'));
    }
  };

  const removeMember = async (memberId: number) => {
    if (!account) return;
    if (!window.confirm(tr("Retirer cette personne ?"))) return;
    try {
      const res = await fetch(`${API}/api/pro-members/${account.id}/members/${memberId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        loadMembers();
      } else {
        alert(trHors(data.message || "Cette personne n'a pas pu être retirée. Réessayez."));
      }
    } catch { alert(tr("Erreur de connexion : rien n'a été modifié. Réessayez.")); }
  };

  /* ── Fonctions Ma Vitrine ─────────────────────────────────────────────── */

  const loadPublications = async (accountId: string) => {
    setPubsLoading(true);
    try {
      const res = await fetch(`${API}/api/pro-vitrine/${accountId}/publications`);
      const data = await res.json();
      if (data.success) setPublications(data.publications || []);
    } catch { /* ignore */ } finally { setPubsLoading(false); }
  };

  const publishInfo = async () => {
    if (!account) return;
    setVitrineSaving(true);
    setVitrineSuccess('');
    try {
      const res = await fetch(`${API}/api/pro-vitrine/${account.id}/publish-info`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(vitrineInfo),
      });
      const data = await res.json();
      if (data.success) {
        setAccount(prev => prev ? { ...prev, ...vitrineInfo } : prev);
        setVitrineSuccess(trHors('✅ Informations publiées sur votre vitrine !'));
        setTimeout(() => setVitrineSuccess(''), 4000);
      } else {
        alert(trHors(data.message || "Les informations n'ont pas pu être enregistrées."));
      }
    } catch { alert(tr("Erreur de connexion : rien n'a été enregistré. Réessayez.")); } finally { setVitrineSaving(false); }
  };

  const publishServices = async () => {
    if (!account) return;
    setServicesSaving(true);
    try {
      const res = await fetch(`${API}/api/pro-vitrine/${account.id}/publish-info`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ services: editServices, specialties: editSpecialties }),
      });
      const data = await res.json();
      if (data.success) {
        setAccount(prev => prev ? { ...prev, services: editServices, specialties: editSpecialties } : prev);
        setServicesSuccess(true);
        setTimeout(() => setServicesSuccess(false), 3500);
      } else {
        alert(trHors(data.message || "Les services n'ont pas pu être enregistrés."));
      }
    } catch { alert(tr("Erreur de connexion : rien n'a été enregistré. Réessayez.")); } finally { setServicesSaving(false); }
  };

  const addPublication = async () => {
    if (!account || !newPub.titre.trim()) return;
    setPubSaving(true);
    try {
      const res = await fetch(`${API}/api/pro-vitrine/${account.id}/publications`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(newPub),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setPublications(prev => [data.publication, ...prev]);
        setNewPub({ type: 'annonce', titre: '', contenu: '', prix: '', disponible: true, image: null, video: null });
        setShowAddPub(false);
        setPubSuccess(true);
        setTimeout(() => setPubSuccess(false), 3000);
      } else {
        alert(trHors(data.message || "La publication n'a pas pu être enregistrée."));
      }
    } catch { alert(tr("Erreur de connexion : rien n'a été publié. Réessayez.")); } finally { setPubSaving(false); }
  };

  const deletePublication = async (pubId: string) => {
    if (!account) return;
    if (!window.confirm(tr("Supprimer cette publication ?"))) return;
    try {
      const res = await fetch(`${API}/api/pro-vitrine/${account.id}/publications/${pubId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setPublications(prev => prev.filter(p => p.id !== pubId));
      } else {
        alert(trHors(data.message || "La publication n'a pas pu être supprimée."));
      }
    } catch { alert(tr("Erreur de connexion : rien n'a été supprimé. Réessayez.")); }
  };

  const toggleDisponible = async (pub: PublicationPro) => {
    if (!account) return;
    try {
      const res = await fetch(`${API}/api/pro-vitrine/${account.id}/publications/${pub.id}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ disponible: !pub.disponible }),
      });
      const data = await res.json();
      if (data.success) {
        setPublications(prev => prev.map(p => p.id === pub.id ? { ...p, disponible: !p.disponible } : p));
      }
    } catch { /* ignore */ }
  };

  const handlePubImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { alert(tr("Image max 2 Mo")); return; }
    const reader = new FileReader();
    reader.onloadend = () => setNewPub(prev => ({ ...prev, image: reader.result as string, video: null }));
    reader.readAsDataURL(file);
  };

  const handlePubVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) { alert(tr("Vidéo max 50 Mo")); return; }
    const url = URL.createObjectURL(file);
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      if (vid.duration > 31) { alert(tr("La vidéo doit faire maximum 30 secondes")); return; }
      setPubVideoLoading(true);
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewPub(prev => ({ ...prev, video: reader.result as string, image: null }));
        setPubVideoLoading(false);
      };
      reader.readAsDataURL(file);
    };
    vid.src = apercuFichier(url) || "";
  };

  const loadMesDemandes = async () => {
    setLoadingDemandes(true);
    try {
      const res = await fetch(`${API}/api/withdrawal-requests/mes-demandes`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setMesDemandes(data.demandes || []);
    } catch { /* ignore */ } finally {
      setLoadingDemandes(false);
    }
  };

  const soumettreRetrait = async () => {
    if (!account) return;
    const montant = parseInt(retraitMontant);
    if (!montant || montant < 100_000) return setRetraitMsg(trHors('Montant minimum : 100 000 GNF'));
    if (!retraitCoord) return setRetraitMsg(trHors('Indiquez vos coordonnées de paiement (Orange Money...)'));
    setRetraitLoading(true);
    setRetraitMsg('');
    try {
      const r = await fetch(`${API}/api/withdrawal-requests`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proAccountId: account.id,
          montant,
          motif: retraitMotif,
          coordonneesPaiement: retraitCoord
        })
      });
      const d = await r.json();
      if (d.success) {
        setRetraitMsg('✅ ' + trHors(d.message));
        setRetraitMontant(''); setRetraitMotif(''); setRetraitCoord('');
        loadMesDemandes();
      } else {
        setRetraitMsg('❌ ' + trHors(d.message));
      }
    } finally { setRetraitLoading(false); }
  };

  const loadAppointments = useCallback(async (proId: string) => {
    try {
      const res  = await fetch(`${API}/api/appointments/professional/${proId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) { setAppointments(data.appointments || []); setDemandesVerrouillees(data.demandesEnAttente || 0); }
    } catch (err) {
      console.error(err);
    }
  }, [token]);

  /* ---- Accepter ---- */
  const handleAccept = async (aptId: string, videoUrl?: string): Promise<boolean> => {
    setActionLoading(aptId);
    try {
      const body: Record<string, unknown> = {
        responseMessage: videoUrl ? "Réponse vidéo envoyée" : "Rendez-vous confirmé",
      };
      if (videoUrl) body.responseVideoUrl = videoUrl;

      const res  = await fetch(`${API}/api/appointments/accept/${aptId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (account) await loadAppointments(account.id);
        setTab("history");
        if (data.dansGestion === false) alert(tr("C'est bien enregistré, mais la fiche n'a pas pu être créée dans votre gestion. Ajoutez-la à la main."));
        if (data.positionManquante) {
          alert(tr("Rendez-vous accepté.\n\n📍 Votre client ne peut pas encore être guidé jusqu'à vous : indiquez la position de votre établissement dans « Paramètres » (bouton « Je suis dans mon établissement »)."));
        }
        return true;
      }
      alert(trHors(data.message || "Le rendez-vous n'a pas pu être accepté. Réessayez."));
      return false;
    } catch (err) {
      console.error(err);
      alert(tr("Erreur de connexion : le rendez-vous n'a pas été accepté. Réessayez."));
      return false;
    } finally {
      setActionLoading(null);
    }
  };

  /* ---- Refuser, ou annuler un rendez-vous déjà accepté ---- */
  const annuleAccepte = appointments.some((a) => a.id === rejectId && a.status === "accepted");
  const handleReject = async () => {
    if (!rejectId || !account) return;
    setActionLoading(rejectId);
    try {
      const res  = await fetch(`${API}/api/appointments/reject/${rejectId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ responseMessage: annuleAccepte ? ["Rendez-vous annulé", rejectReason.trim()].filter(Boolean).join(" : ") : rejectReason.trim() || "Rendez-vous refusé" }),
      });
      const data = await res.json();
      if (data.success) {
        await loadAppointments(account.id);
        setRejectId(null);
        setRejectReason("");
      } else {
        alert(trHors(data.message || "Le refus n'a pas pu être enregistré."));
      }
    } catch (err) {
      console.error(err);
      alert(tr("Connexion impossible : rien n'a été enregistré. Réessayez."));
    } finally {
      setActionLoading(null);
    }
  };

  /* ---- Ouverture modal vidéo ---- */
  const openVideoModal = (aptId: string) => {
    currentAptIdRef.current = aptId;
    setResponseVideoId(aptId);
    setVideoSent(false);
    setProVideoFile(null);
    if (proVideoPreview) URL.revokeObjectURL(proVideoPreview);
    setProVideoPreview(null);
  };

  /* ---- Sélection fichier vidéo (pro) ---- */
  const handleProVideoFile = (file: File) => {
    if (file.size > 200 * 1024 * 1024) {
      alert(tr("Vidéo trop volumineuse (maximum 200 MB)."));
      return;
    }
    setProVideoFile(file);
    const url = URL.createObjectURL(file);
    if (proVideoPreview) URL.revokeObjectURL(proVideoPreview);
    setProVideoPreview(url);
  };

  /* ---- Envoi vidéo réponse ---- */
  const sendProVideo = async () => {
    if (!proVideoFile) return;
    const capturedId = currentAptIdRef.current;
    if (!capturedId) return;
    const reader = new FileReader();
    reader.onloadend = async () => {
      // « Envoyé » seulement si le serveur a bien enregistré la réponse
      const ok = await handleAccept(capturedId, reader.result as string);
      if (ok) setVideoSent(true);
    };
    reader.readAsDataURL(proVideoFile);
  };

  /* ---- Upload logo ---- */
  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !account) return;
    e.target.value = "";
    let base64: string;
    try {
      // Converti en PNG 512 px : s'affiche partout et sert d'icône d'application
      base64 = await normaliserLogo(file);
    } catch (err) { alert((err as Error).message); return; }
    setLogoUploading(true);
    setLogoSuccess(false);
    try {
      const res  = await fetch(`${API}/api/professionals/${account.id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ photo: base64 }),
      });
      const data = await res.json();
      if (data.success) {
        setAccount(prev => prev ? { ...prev, photo: base64 } : prev);
        setLogoSuccess(true);
        setTimeout(() => setLogoSuccess(false), 3500);
      } else {
        alert(trHors(data.message || "Le logo n'a pas pu être enregistré."));
      }
    } catch {
      alert(tr("Erreur de connexion : le logo n'a pas été enregistré."));
    } finally {
      setLogoUploading(false);
    }
  };

  /* ---- Chargement menu restaurant ---- */
  const loadMenuItems = (acc: ProAccount) => {
    if (acc.type === 'restaurant') {
      const items = (acc.services || []).filter((s): s is MenuItem => typeof s === 'object' && s !== null && !!s.name);
      setMenuItems(items);
    }
  };

  /* ---- Sauvegarder le menu ---- */
  const saveMenu = async (updatedItems: MenuItem[]): Promise<boolean> => {
    if (!account) return false;
    setMenuSaving(true);
    try {
      const res = await fetch(`${API}/api/professionals/${account.id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ services: updatedItems }),
      });
      const data = await res.json();
      if (data.success) {
        setMenuItems(updatedItems);
        setAccount(prev => prev ? { ...prev, services: updatedItems } : prev);
        return true;
      }
      alert(trHors(data.message || "Le menu n'a pas pu être enregistré."));
      return false;
    } catch (err) {
      console.error(err);
      alert(tr("Connexion impossible : rien n'a été enregistré. Réessayez."));
      return false;
    }
    finally { setMenuSaving(false); }
  };

  const addMenuItem = async () => {
    if (!newMenuItem.name.trim() || !newMenuItem.price.trim()) {
      alert(tr("Nom et prix requis"));
      return;
    }
    const updated = [...menuItems, { ...newMenuItem }];
    if (!(await saveMenu(updated))) return;
    setNewMenuItem({ name: '', price: '', category: 'Plat', description: '' });
    setShowAddMenuItem(false);
  };

  const removeMenuItem = async (idx: number) => {
    const updated = menuItems.filter((_, i) => i !== idx);
    await saveMenu(updated);
  };

  /* ---- Publier un cours (école/prof) ---- */
  const publishCourse = async () => {
    if (!newCourseData.title.trim()) { alert(tr("Titre requis")); return; }
    setCourseSaving(true);
    try {
      const formData = new FormData();
      formData.append("title", newCourseData.title.trim());
      formData.append("description", newCourseData.description);
      formData.append("type", newCourseData.type);
      formData.append("category", newCourseData.category);
      if (newCourseData.mediaFile) formData.append("media", newCourseData.mediaFile);
      const res = await fetch(`${API}/api/education/courses/publish`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (res.ok) {
        alert(tr("Cours publié avec succès !"));
        setShowPublishCourse(false);
        setNewCourseData({ title: '', description: '', type: 'audio', category: '', mediaFile: null });
      } else {
        alert(trHors((await res.json().catch((): null => null))?.message || "Erreur lors de la publication"));
      }
    } catch (err) { console.error(err); alert(tr("Connexion impossible : rien n'a été enregistré. Réessayez.")); }
    finally { setCourseSaving(false); }
  };

  /* ---- Calculs dérivés ---- */
  const pendingApts  = appointments.filter((a) => a.status === "pending");
  const handledApts  = appointments.filter((a) => a.status !== "pending");
  const filteredHist = historyFilter === "all"
    ? handledApts
    : handledApts.filter((a) => a.status === historyFilter);
  const stats = {
    total:    appointments.length + demandesVerrouillees,
    pending:  pendingApts.length + demandesVerrouillees,
    accepted: appointments.filter((a) => a.status === "accepted").length,
    rejected: appointments.filter((a) => a.status === "rejected").length,
  };

  /* ============================================================
     LOADING / NOT FOUND
     ============================================================ */
  if (loading) return (
    <div className="relative min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
      <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
      <div className="flex flex-col items-center gap-3">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
        <p className="text-gray-500 dark:text-gray-400 text-sm">{tr("Chargement de votre espace...")}</p>
      </div>
    </div>
  );

  if (!account) return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
      <div className="text-center">
        <div className="text-5xl mb-4">⚠️</div>
        <p className="text-red-500 font-medium mb-4">{tr("Compte professionnel non trouvé")}</p>
        <button onClick={() => navigate("/compte")}
          className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-medium whitespace-nowrap shrink-0">
          {tr("← Retour")}
        </button>
      </div>
    </div>
  );

  const currentUser = getSessionUser();
  const isAdminViewing = isAdmin(currentUser) && currentUser?.numeroH !== account.ownerNumeroH;
  // Formule Visibilité + Rendez-vous → pas de Gestion Interne (sauf si payée à part).
  // Lit directement planType pour ne pas dépendre du champ calculé par le serveur.
  const hasGestionInterne = account.hasGestionInterne ?? (
    account.planType !== "visibility" ||
    (!!account.gestionInterneValidUntil && new Date(account.gestionInterneValidUntil) > new Date())
  );
  // Moftal Pay n'apparaît jamais pour la formule Visibilité + Rendez-vous.
  const showMoftalPay = hasGestionInterne && account.planType !== "visibility";

  // Mur d'abonnement — bypassé pour les admins (ils doivent pouvoir inspecter n'importe quel dashboard)
  // Abonnement non payé : le compte reste visible, mais ses demandes et ses données
  // sont fermées (par le serveur) jusqu'au paiement. Formule Visibilité : la page
  // reste ouverte avec un bandeau ; Gestion Interne : tout passe par le paiement.
  const impaye = account.abonnementAJour === false && account.subscriptionStatus !== "blocked" && account.subscriptionStatus !== "never_paid";
  if (!isAdminViewing && account.status === "approved" && account.subscriptionStatus
      && (account.subscriptionStatus === "blocked" || account.subscriptionStatus === "never_paid"
        || (impaye && (account.planType !== "visibility" || voirPaiementAbonnement)))) {
    return (
      <SubscriptionPaymentWall account={account} userData={userData} onSuccess={() => window.location.reload()} />
    );
  }

  // Formule « Visibilité + Gestion Interne » vue sur le site Moftal par son
  // propriétaire : tout se fait dans SA propre application. Ici, seulement
  // « Installer ma gestion interne » et « Partager le lien ». Dans l'application
  // (gestions.moftal.com), cette page reste complète : demandes, historique,
  // membres, retrait, paramètres, profil et vitrine.
  const dansAppGestion = window.location.hostname.startsWith("gestions.");
  const estProprietaireCompte = !!currentUser && currentUser.numeroH === account.ownerNumeroH;
  // ?rdv=1 : bouton « Demandes de rendez-vous » de la gestion ou notification → la page complète
  const pourSesRendezVous = new URLSearchParams(window.location.search).get("rdv") === "1";
  if (!dansAppGestion && !pourSesRendezVous && estProprietaireCompte && account.status === "approved" && hasGestionInterne && account.planType !== "visibility") {
    return <AccueilAppGestion account={account} couleur={SERVICE_MANIFEST_COLOR[serviceKey] || "#1a8f1a"} />;
  }

  /* ============================================================
     RENDU PRINCIPAL
     ============================================================ */
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">

      {/* Bannière super admin — visible uniquement quand l'admin consulte un compte qui ne lui appartient pas */}
      {isAdminViewing && (
        <div className="bg-amber-500 text-white px-4 py-2 flex items-center justify-between gap-3 text-sm font-semibold sticky top-[72px] z-50 shadow-md">
          <span>{tr("👁️ Mode Admin — Vue lecture seule · Compte de")}{" "}<strong>{account.ownerNumeroH}</strong></span>
          <span className="text-xs bg-white/20 px-2 py-0.5 rounded-full">{tr("Profil modifiable par l'admin")}</span>
        </div>
      )}
      {impaye && !isAdminViewing && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 px-4 py-2.5 text-sm flex flex-wrap items-center justify-between gap-2">
          <span>🔒 {demandesVerrouillees > 0
            ? tr("{n} demande(s) de clients en attente. Réglez votre abonnement pour les voir et répondre.", { n: demandesVerrouillees })
            : tr("Votre abonnement est terminé. Réglez-le pour voir vos prochaines demandes et y répondre.")}{" "}{tr("Votre compte reste visible et tout est gardé.")}</span>
          <button onClick={() => setVoirPaiementAbonnement(true)} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold">
            {tr("Régler maintenant")}
          </button>
        </div>
      )}
      {/* Admin : formule en clair (la changer), ouvrir la gestion, lien de l'application */}
      {isAdminViewing && <AdminCarteFormule account={account} />}

      {/* ══════════════════════════════════════════
          HEADER SERVICE (gradient)
          ══════════════════════════════════════════ */}
      <div className={`bg-gradient-to-r ${svc.bgGradient} text-white`}>
        <div className="max-w-5xl mx-auto px-4 pt-4 pb-6">

          {/* Bouton retour + badge service */}
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <button
              onClick={() => navigate("/compte")}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-medium transition-colors min-h-[36px] whitespace-nowrap shrink-0"
            >
              {tr("← Retour")}
            </button>
            <span className="text-xs bg-white/25 px-3 py-1 rounded-full font-semibold tracking-wide uppercase">
              {svc.icon} {tr(svc.label)}
            </span>
            {/* Moftal Pay — pas pour la formule Visibilité + Rendez-vous */}
            {(showMoftalPay || (estProprietaireCompte && account.status === "approved")) && (
              <div className="ml-auto flex flex-wrap justify-end items-center gap-2">
                {/* Réseau entre professionnels : toutes les formules (un bouton, pas un onglet) */}
                {estProprietaireCompte && account.status === "approved" && (
                  <button
                    onClick={() => navigate(`/confreres/${account.id}`)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-medium transition-colors min-h-[36px] whitespace-nowrap"
                  >
                    {tr("🤝 Mes confrères")}
                  </button>
                )}
                {showMoftalPay && (
                  <button
                    onClick={() => navigate(`/moftal-pay-pro?compte=${account.id}`)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-medium transition-colors min-h-[36px]"
                  >
                    {tr("💰 Moftal Pay")}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Identité du compte */}
          <div className="flex items-start gap-4 mb-6">
            <div className="w-16 h-16 rounded-2xl flex-shrink-0 shadow-inner overflow-hidden border-2 border-white/30">
              {/* Logo de l'établissement (initiale si illisible) — jamais un emoji à sa place */}
              <LogoEtablissement src={account.photo} name={account.name} type={account.type} fontSize={28} />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold leading-tight">{account.name}</h1>
              <p className="text-white/75 text-sm mt-1">{tr(typeInfo.label)} · {account.city}{account.country ? `, ${account.country}` : ""}</p>
              <p className="text-white/60 text-xs mt-1">{tr(svc.welcomeMsg)}</p>
              {account.status === "approved" && (
                <span className="inline-flex items-center gap-1 mt-2 text-xs bg-white/20 px-2.5 py-0.5 rounded-full font-medium">
                  {tr("✓ Compte vérifié")}
                </span>
              )}
            </div>
          </div>

          {/* Statistiques */}
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
            {[
              { label: "Total",      value: stats.total,    extra: "" },
              { label: "En attente", value: stats.pending,  extra: stats.pending > 0 ? "ring-2 ring-yellow-300" : "" },
              { label: "Acceptés",   value: stats.accepted, extra: "" },
              { label: "Refusés",    value: stats.rejected, extra: "" },
            ].map((s) => (
              <div key={s.label}
                className={`bg-white/15 rounded-xl px-1 py-3 sm:p-3 text-center ${s.extra}`}>
                <div className="text-2xl font-extrabold leading-none">{s.value}</div>
                <div className="text-[11px] sm:text-xs text-white/75 mt-1 leading-tight">{tr(s.label)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════
          APPLICATION INSTALLABLE
          Icône + nom propres à l'établissement, accès direct à cet espace
          ══════════════════════════════════════════ */}
      {/* Formule Visibilité + Rendez-vous : ni app installable, ni lien de partage.
          Admin : la carte « Formule » au-dessus donne le bon lien (celui de la gestion). */}
      {hasGestionInterne && !isAdminViewing && (<>
      <DynamicAppManifest
        name={account.name}
        description={`Gestion ${typeInfo.label} — ${account.name}`}
        proId={account.id}
        // L'application installée s'ouvre sur la gestion interne complète
        startUrl={account.tenant_code ? `/${getTypeInfo(account.type).path}/${account.tenant_code}` : `/espace-pro/${account.id}`}
        themeColor={SERVICE_MANIFEST_COLOR[serviceKey] || "#1a8f1a"}
      />
      <div className="max-w-5xl mx-auto px-4 pt-3 pb-2 space-y-3">
        {/* App du professionnel */}
        <div className="flex items-center gap-3 bg-white rounded-xl border border-emerald-100 shadow-sm px-4 py-3">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-gray-800">{tr("📲 Votre app de gestion")}</p>
            <p className="text-xs text-gray-500 mt-0.5">{tr("Installez votre espace — icône avec votre logo sur votre écran d'accueil")}</p>
          </div>
          <InstallAppButton />
        </div>

        {/* Lien à partager aux clients */}
        <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-100 dark:border-blue-800 px-4 py-3">
          <p className="text-sm font-semibold text-blue-800 dark:text-blue-200 mb-1">
            {tr("🔗 Partagez votre app à vos clients")}
          </p>
          <p className="text-xs text-blue-600 dark:text-blue-400 mb-2">
            {tr("Vos patients / élèves / clients installent votre app directement sur leur téléphone avec votre logo.")}
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-xs bg-white dark:bg-gray-800 border border-blue-200 dark:border-blue-700 rounded-lg px-3 py-2 text-blue-700 dark:text-blue-300 truncate">
              {window.location.origin}/installer-app/{account?.id}
            </code>
            <button
              onClick={copyClientLink}
              className="flex-shrink-0 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              {clientLinkCopied ? tr("✅ Copié") : tr("📋 Copier")}
            </button>
          </div>
          <p className="text-xs text-blue-500 dark:text-blue-400 mt-1.5">
            {tr("Envoyez ce lien par message, SMS ou affichez-le dans votre local.")}
          </p>
        </div>
      </div>
      </>)}

      {/* ══════════════════════════════════════════
          ONGLETS DE NAVIGATION
          ══════════════════════════════════════════ */}
      <div className="bg-white dark:bg-gray-800 shadow-sm sticky top-[72px] z-40 border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-5xl mx-auto px-4">
          <div className="flex overflow-x-auto">
            {([
              { key: "pending"  as TabType, icon: "⏳", label: "Demandes",   badge: pendingApts.length },
              { key: "history"  as TabType, icon: "📋", label: "Historique", badge: 0 },
              // Membres et Cours = Gestion Interne ; Retrait = Moftal Pay → absents de la formule Visibilité + Rendez-vous
              ...(hasGestionInterne ? [{ key: "membres" as TabType, icon: "👥", label: memberLabel.tab, badge: 0 }] : []),
              // Formule Visibilité + Rendez-vous : 3 onglets seulement (le menu reste accessible depuis Paramètres)
              ...(hasGestionInterne && account.type === 'restaurant' ? [{ key: "menu" as TabType, icon: "🍽️", label: "Mon Menu", badge: 0 }] : []),
              ...(hasGestionInterne && account.type === 'school' ? [{ key: "cours" as TabType, icon: "📚", label: "Cours", badge: 0 }] : []),
              ...(showMoftalPay ? [{ key: "retrait" as TabType, icon: "💸", label: "Retrait", badge: mesDemandes.filter(d => d.statut === 'en_attente').length }] : []),
              // Un seul bouton Paramètres : profil + modification du profil (vue "vitrine")
              { key: "profile"  as TabType, icon: "⚙️", label: "Paramètres", badge: 0 },
            ]).map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`flex flex-col sm:flex-row items-center gap-0.5 sm:gap-2 px-2 sm:px-4 py-2 sm:py-3.5 text-xs sm:text-sm font-medium border-b-2 transition-colors flex-1 justify-center whitespace-nowrap ${
                  tab === t.key || (t.key === "profile" && (tab === "vitrine" || (tab === "menu" && !hasGestionInterne)))
                    ? svc.tabActive
                    : "border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                }`}
              >
                <span>{t.icon}</span>
                <span>{tr(t.label)}</span>
                {t.badge > 0 && (
                  <span className="bg-red-500 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center font-bold">
                    {t.badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════
          CONTENU
          ══════════════════════════════════════════ */}
      <div className="max-w-5xl mx-auto px-4 py-6">

        {/* ─────────────────────────────
            ONGLET : DEMANDES EN ATTENTE
            ───────────────────────────── */}
        {/* Rappel : sans position, les clients ne peuvent pas être guidés jusqu'à l'établissement */}
        {tab !== "profile" && account.latitude == null && (
          <button type="button" onClick={() => setTab("profile")}
            className="w-full text-left mb-4 px-4 py-3 rounded-2xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100">
            <span className="font-bold text-emerald-900 text-sm">{tr("📍 Ajoutez la position de votre établissement")}</span>
            <span className="block text-xs text-emerald-800 mt-0.5">{tr("Vos clients avec un rendez-vous accepté seront guidés jusqu'à votre porte. Une minute, sur place.")}</span>
          </button>
        )}

        {tab === "pending" && (
          <div>
            {/* Commandes reçues sur l'Échange (ce que le pro a publié) */}
            <CommandesRecues />
            {pendingApts.length === 0 ? (
              <div className="text-center py-20">
                <div className="text-6xl mb-4">📭</div>
                <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-300">
                  {demandesVerrouillees > 0 ? tr("🔒 {n} demande(s) à voir après paiement", { n: demandesVerrouillees }) : tr("Aucune demande en attente")}
                </h3>
                <p className="text-gray-500 dark:text-gray-400 mt-1 text-sm">
                  {demandesVerrouillees > 0 ? tr("Elles s'ouvriront ici dès que votre abonnement sera réglé.") : tr("Les nouvelles demandes de rendez-vous apparaîtront ici")}
                </p>
                <button
                  onClick={() => account && loadAppointments(account.id)}
                  className={`mt-5 px-5 py-2 ${svc.btnPrimary} text-white rounded-xl text-sm font-medium transition-colors`}
                >
                  {tr("🔄 Actualiser")}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-bold text-gray-900 dark:text-gray-100">
                    {tr(pendingApts.length > 1 ? "{n} demandes" : "{n} demande", { n: pendingApts.length })}{" "}{tr("en attente")}
                  </h2>
                  <button
                    onClick={() => account && loadAppointments(account.id)}
                    className="text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 flex items-center gap-1"
                  >
                    {tr("🔄 Actualiser")}
                  </button>
                </div>

                {pendingApts.map((apt) => (
                  <div key={apt.id}
                    className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm overflow-hidden ring-1 ${svc.ringColor}`}
                  >
                    {/* Barre de couleur service en haut */}
                    <div className={`h-1.5 bg-gradient-to-r ${svc.bgGradient}`} />

                    <div className="p-4 sm:p-5">
                      {/* Info patient */}
                      <div className="flex items-start gap-3 mb-4">
                        <div className={`w-12 h-12 rounded-full ${svc.lightBg} ${svc.darkBg} flex items-center justify-center text-xl flex-shrink-0 font-bold`}>
                          {apt.patientName?.charAt(0)?.toUpperCase() || "?"}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center flex-wrap gap-2">
                            <span className="font-bold text-gray-900 dark:text-gray-100">{apt.patientName}</span>
                            <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                              apt.type === "video"
                                ? "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300"
                                : "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
                            }`}>
                              {apt.type === "video" ? tr("📹 Vidéo") : tr("📝 Écrit")}
                            </span>
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                            ID: {apt.patientNumeroH}{" "}{tr("· Reçu le")}{" "}{new Date(apt.created_at).toLocaleDateString(localeDate())}
                          </p>
                        </div>
                      </div>

                      {/* Détails du rendez-vous */}
                      <div className={`${svc.lightBg} ${svc.darkBg} rounded-xl p-3.5 mb-4`}>
                        {apt.type === "written" ? (
                          <div className="grid grid-cols-3 gap-3 text-sm">
                            <div>
                              <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-0.5">{tr("📅 Date")}</p>
                              <p className="font-semibold text-gray-900 dark:text-gray-100">
                                {apt.appointmentDate
                                  ? new Date(apt.appointmentDate).toLocaleDateString(localeDate())
                                  : "—"}
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-0.5">{tr("🕐 Heure")}</p>
                              <p className="font-semibold text-gray-900 dark:text-gray-100">{apt.appointmentTime || "—"}</p>
                            </div>
                            <div>
                              <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-0.5">{tr("🔧 Service")}</p>
                              <p className="font-semibold text-gray-900 dark:text-gray-100 truncate">{apt.service || "—"}</p>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-2">
                              {tr("Message vidéo du patient (10 secondes)")}
                            </p>
                            {apt.videoUrl ? (
                              <video src={apt.videoUrl} controls
                                className="w-full max-w-sm rounded-lg shadow-sm"
                                style={{ maxHeight: "180px" }}
                              />
                            ) : (
                              <p className="text-gray-400 text-xs italic">{tr("Vidéo non disponible")}</p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Boutons d'action — masqués en mode admin lecture seule */}
                      {isAdminViewing ? (
                        <p className="text-xs text-amber-600 dark:text-amber-400 font-medium bg-amber-50 dark:bg-amber-900/20 rounded-lg px-3 py-2">
                          {tr("👁️ Vue admin — Vous ne pouvez pas agir sur ce rendez-vous")}
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <button
                            onClick={() => handleAccept(apt.id)}
                            disabled={!!actionLoading}
                            className="flex-1 sm:flex-none min-h-[42px] px-4 py-2 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5"
                          >
                            {actionLoading === apt.id
                              ? <span className="animate-spin">⏳</span>
                              : <>{tr("✅ Accepter")}</>}
                          </button>
                          <button
                            onClick={() => openVideoModal(apt.id)}
                            disabled={!!actionLoading}
                            className="flex-1 sm:flex-none min-h-[42px] px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5"
                          >
                            {tr("🎥 Accepter + Vidéo 30s")}
                          </button>
                          <button
                            onClick={() => { setRejectId(apt.id); setRejectReason(""); }}
                            disabled={!!actionLoading}
                            className="flex-1 sm:flex-none min-h-[42px] px-4 py-2 bg-red-100 hover:bg-red-200 text-red-600 border border-red-200 disabled:opacity-50 text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5"
                          >
                            {tr("❌ Refuser")}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─────────────────────────────
            ONGLET : HISTORIQUE
            ───────────────────────────── */}
        {tab === "history" && (
          <div>
            {/* Filtres */}
            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <h2 className="font-bold text-gray-900 dark:text-gray-100">{tr("Historique des rendez-vous")}</h2>
              <div className="flex gap-1.5 flex-wrap">
                {([
                  { key: "all"      as HistoryFilter, label: "Tous",     count: handledApts.length },
                  { key: "accepted" as HistoryFilter, label: "Acceptés", count: stats.accepted },
                  { key: "rejected" as HistoryFilter, label: "Refusés",  count: stats.rejected },
                ] as const).map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setHistoryFilter(f.key)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                      historyFilter === f.key
                        ? `${svc.btnPrimary} text-white`
                        : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600"
                    }`}
                  >
                    {tr(f.label)} <span className="opacity-70">({f.count})</span>
                  </button>
                ))}
              </div>
            </div>

            {filteredHist.length === 0 ? (
              <div className="text-center py-16">
                <div className="text-5xl mb-3">📂</div>
                <p className="text-gray-500 dark:text-gray-400">{tr("Aucun rendez-vous dans cette catégorie")}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredHist.map((apt) => (
                  <div key={apt.id}
                    className="bg-white dark:bg-gray-800 rounded-xl shadow-sm ring-1 ring-gray-200 dark:ring-gray-700 p-4 flex items-center gap-3"
                  >
                    <span className={`w-10 h-10 rounded-full flex items-center justify-center text-lg flex-shrink-0 ${
                      apt.status === "accepted"
                        ? "bg-green-100 dark:bg-green-900/30"
                        : "bg-red-100 dark:bg-red-900/30"
                    }`}>
                      {apt.status === "accepted" ? "✅" : "❌"}
                    </span>

                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-gray-900 dark:text-gray-100 text-sm truncate">
                        {apt.patientName}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        {apt.type === "video"
                          ? tr("📹 Rendez-vous vidéo")
                          : `📅 ${apt.appointmentDate ? new Date(apt.appointmentDate).toLocaleDateString(localeDate()) : ""} ${apt.appointmentTime || ""}`}
                        {apt.service ? ` · ${apt.service}` : ""}
                      </p>
                      {apt.responseMessage && (
                        <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 truncate italic">
                          {apt.responseMessage === "Annulé par le client" ? tr("Annulé par le client") : <>{tr("Réponse :")}{" "}{apt.responseMessage}</>}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1 flex-shrink-0">
                      <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                        apt.status === "accepted"
                          ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300"
                          : "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                      }`}>
                        {apt.status === "accepted" ? tr("Accepté") : /^(Annulé par le client|Rendez-vous annulé)/.test(apt.responseMessage || "") ? tr("Annulé") : tr("Refusé")}
                      </span>
                      <span className="text-xs text-gray-400 dark:text-gray-500">
                        {new Date(apt.created_at).toLocaleDateString(localeDate())}
                      </span>
                      {apt.status === "accepted" && (!apt.appointmentDate || apt.appointmentDate.slice(0, 10) >= new Date().toISOString().slice(0, 10)) && (
                        <button onClick={() => { setRejectId(apt.id); setRejectReason(""); }} className="min-h-[40px] px-2 text-xs font-semibold text-red-700 dark:text-red-300 underline">
                          {tr("Annuler")}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─────────────────────────────
            ONGLET : MON MENU (Restaurant)
            ───────────────────────────── */}
        {tab === "menu" && account.type === "restaurant" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h2 className="font-bold text-gray-900 dark:text-gray-100 text-lg">
                {tr("🍽️ Mon Menu —")}{" "}{tr(menuItems.length > 1 ? "{n} plats" : "{n} plat", { n: menuItems.length })}
              </h2>
              <button
                onClick={() => setShowAddMenuItem(true)}
                className={`min-h-[42px] px-4 py-2 ${svc.btnPrimary} text-white text-sm font-semibold rounded-xl transition-colors`}
              >
                {tr("➕ Ajouter un plat")}
              </button>
            </div>

            {/* Onglets catégories */}
            {menuItems.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {['Tous', ...Array.from(new Set(menuItems.map(m => m.category || 'Plat')))].map(cat => (
                  <button key={cat} onClick={() => setMenuTab(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${menuTab === cat ? `${svc.btnPrimary} text-white` : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'}`}>
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {menuItems.length === 0 ? (
              <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-2xl shadow-sm">
                <div className="text-6xl mb-4">🍽️</div>
                <p className="text-gray-500 dark:text-gray-400 font-medium">{tr("Votre menu est vide")}</p>
                <p className="text-sm text-gray-400 mt-1">{tr("Ajoutez vos plats pour que les clients puissent les voir")}</p>
                <button onClick={() => setShowAddMenuItem(true)}
                  className={`mt-4 px-5 py-2 ${svc.btnPrimary} text-white font-semibold rounded-xl text-sm`}>
                  {tr("➕ Ajouter le premier plat")}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {menuItems.filter(m => menuTab === 'Tous' || (m.category || 'Plat') === menuTab).map((item, idx) => (
                  <div key={idx} className={`bg-white dark:bg-gray-800 rounded-xl shadow-sm ring-1 ${svc.ringColor} p-4 flex items-start justify-between gap-3`}>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-gray-900 dark:text-gray-100">{item.name}</p>
                      {item.description && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{item.description}</p>}
                      <span className={`inline-block mt-1 px-2 py-0.5 ${svc.badgeBg} rounded text-xs`}>{item.category}</span>
                    </div>
                    <div className="flex flex-col items-end gap-2 flex-shrink-0">
                      <span className="font-bold text-orange-600 dark:text-orange-400 text-sm whitespace-nowrap">{item.price}</span>
                      {!isAdminViewing && (
                        <button onClick={() => removeMenuItem(idx)} disabled={menuSaving}
                          className="text-xs text-red-500 hover:text-red-700 font-medium">
                          {tr("🗑️ Suppr.")}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Formulaire ajout plat */}
            {showAddMenuItem && !isAdminViewing && (
              <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center p-4">
                <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 w-full max-w-md shadow-2xl">
                  <h3 className="text-base font-bold text-gray-900 dark:text-gray-100 mb-4">{tr("➕ Ajouter un plat au menu")}</h3>
                  <div className="space-y-3">
                    <input type="text" placeholder={tr("Nom du plat *")} value={newMenuItem.name}
                      onChange={e => setNewMenuItem(p => ({ ...p, name: e.target.value }))}
                      className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    <input type="text" placeholder={tr("Prix (ex: 15 000 FG) *")} value={newMenuItem.price}
                      onChange={e => setNewMenuItem(p => ({ ...p, price: e.target.value }))}
                      className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-orange-400" />
                    <select value={newMenuItem.category} onChange={e => setNewMenuItem(p => ({ ...p, category: e.target.value }))}
                      className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-orange-400">
                      <option value="Plat">{tr("Plat principal")}</option>
                      <option value="Entrée">{tr("Entrée")}</option>
                      <option value="Dessert">{tr("Dessert")}</option>
                      <option value="Boisson">{tr("Boisson")}</option>
                      <option value="Spécialité">{tr("Spécialité")}</option>
                    </select>
                    <textarea placeholder={tr("Description (optionnel)")} value={newMenuItem.description}
                      onChange={e => setNewMenuItem(p => ({ ...p, description: e.target.value }))}
                      rows={2} className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 resize-none focus:outline-none focus:ring-2 focus:ring-orange-400" />
                  </div>
                  <div className="flex flex-wrap gap-3 mt-4">
                    <button onClick={() => setShowAddMenuItem(false)}
                      className="flex-1 min-h-[44px] px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 font-medium rounded-xl">
                      {tr("Annuler")}
                    </button>
                    <button onClick={addMenuItem} disabled={menuSaving}
                      className={`flex-1 min-h-[44px] px-4 py-2 ${svc.btnPrimary} disabled:opacity-50 text-white font-semibold rounded-xl`}>
                      {menuSaving ? tr("⏳ Enregistrement...") : tr("✅ Ajouter")}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─────────────────────────────
            ONGLET : COURS (École / Prof)
            ───────────────────────────── */}
        {tab === "cours" && hasGestionInterne && account.type === "school" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h2 className="font-bold text-gray-900 dark:text-gray-100 text-lg">{tr("📚 Gestion des cours")}</h2>
              <div className="flex gap-2 flex-wrap">
                <button onClick={() => setShowPublishCourse(true)}
                  className={`min-h-[42px] px-4 py-2 ${svc.btnPrimary} text-white text-sm font-semibold rounded-xl transition-colors`}>
                  {tr("➕ Publier un cours")}
                </button>
                <button onClick={() => window.open('/mes-cours', '_blank')}
                  className="min-h-[42px] px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm font-semibold rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
                  {tr("📖 Voir tous les cours")}
                </button>
              </div>
            </div>

            {/* Section lier un apprenant */}
            <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} p-5`}>
              <h3 className="font-bold text-gray-900 dark:text-gray-100 mb-1 flex items-center gap-2">
                {tr("👥 Lier un apprenant à ce cours")}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                {tr("Entrez le NumeroH de l'apprenant pour lui donner accès aux cours de cette école.")}
              </p>
              <div className="flex gap-2">
                <input type="text" placeholder="Ex: G0C0P0R0E0F0 0" value={newStudentId}
                  onChange={e => setNewStudentId(e.target.value)}
                  className="flex-1 border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-400" />
                <button
                  onClick={() => {
                    if (!newStudentId.trim()) return;
                    if (!linkedStudents.includes(newStudentId.trim())) {
                      setLinkedStudents(prev => [...prev, newStudentId.trim()]);
                    }
                    setNewStudentId('');
                  }}
                  className={`min-h-[42px] px-4 py-2 ${svc.btnPrimary} text-white text-sm font-semibold rounded-xl`}>
                  {tr("Lier")}
                </button>
              </div>
              {linkedStudents.length > 0 && (
                <div className="mt-3 space-y-1">
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{tr("Apprenants liés :")}</p>
                  {linkedStudents.map((s, i) => (
                    <div key={i} className="flex items-center justify-between bg-blue-50 dark:bg-blue-900/20 rounded-lg px-3 py-2">
                      <span className="text-sm font-medium text-blue-800 dark:text-blue-300">👤 {s}</span>
                      <button onClick={() => setLinkedStudents(prev => prev.filter((_, j) => j !== i))}
                        className="text-xs text-red-500 hover:text-red-700">{tr("Retirer")}</button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Formulaire publication cours */}
            {showPublishCourse && !isAdminViewing && (
              <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} p-5`}>
                <h3 className="font-bold text-gray-900 dark:text-gray-100 mb-4">{tr("📝 Nouveau cours")}</h3>
                <div className="space-y-3">
                  <input type="text" placeholder={tr("Titre du cours *")} value={newCourseData.title}
                    onChange={e => setNewCourseData(p => ({ ...p, title: e.target.value }))}
                    className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-400" />
                  <textarea placeholder={tr("Description du cours")} value={newCourseData.description}
                    onChange={e => setNewCourseData(p => ({ ...p, description: e.target.value }))}
                    rows={3} className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 resize-none focus:outline-none focus:ring-2 focus:ring-blue-400" />
                  <div className="grid grid-cols-2 gap-3">
                    <select value={newCourseData.type} onChange={e => setNewCourseData(p => ({ ...p, type: e.target.value as typeof newCourseData.type }))}
                      className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-400">
                      <option value="audio">{tr("🎧 Audio")}</option>
                      <option value="video">{tr("🎥 Vidéo")}</option>
                      <option value="ecrit">{tr("📝 Écrit")}</option>
                    </select>
                    <input type="text" placeholder={tr("Catégorie (Maths, Histoire…)")} value={newCourseData.category}
                      onChange={e => setNewCourseData(p => ({ ...p, category: e.target.value }))}
                      className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-400" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">{tr("Fichier (audio, vidéo ou document)")}</label>
                    <input type="file" accept="audio/*,video/*,.pdf,.doc,.docx"
                      onChange={e => {
                        const file = e.target.files?.[0] || null;
                        if (file && (file.type.startsWith('audio/') || file.type.startsWith('video/'))) {
                          const url = URL.createObjectURL(file);
                          const el = document.createElement(file.type.startsWith('video/') ? 'video' : 'audio');
                          el.src = apercuFichier(url) || "";
                          el.onloadedmetadata = () => {
                            URL.revokeObjectURL(url);
                            if (el.duration > 30) {
                              alert(tr("La durée du fichier audio/vidéo ne doit pas dépasser 30 secondes."));
                              e.target.value = '';
                            } else {
                              setNewCourseData(p => ({ ...p, mediaFile: file }));
                            }
                          };
                        } else {
                          setNewCourseData(p => ({ ...p, mediaFile: file }));
                        }
                      }}
                      className="w-full text-sm text-gray-500 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-blue-100 file:text-blue-800 file:font-medium" />
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 mt-4">
                  <button onClick={() => setShowPublishCourse(false)}
                    className="flex-1 min-h-[44px] px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 font-medium rounded-xl">
                    {tr("Annuler")}
                  </button>
                  <button onClick={publishCourse} disabled={courseSaving}
                    className={`flex-1 min-h-[44px] px-4 py-2 ${svc.btnPrimary} disabled:opacity-50 text-white font-semibold rounded-xl`}>
                    {courseSaving ? tr("⏳ Publication...") : tr("📤 Publier le cours")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─────────────────────────────
            ONGLET : RETRAIT PROFESSIONNEL
            ───────────────────────────── */}
        {tab === "retrait" && showMoftalPay && (
          <div className="space-y-4">

            {/* Reçu retrait */}
            {retraitReçu && (
              <ReçuTransaction
                id={retraitReçu.id}
                type="retrait_pro"
                montant={retraitReçu.montant}
                date={retraitReçu.date}
                acteurNom={retraitReçu.acteurNom}
                beneficiaireNom={retraitReçu.beneficiaireNom}
                beneficiaireContact={retraitReçu.beneficiaireContact}
                description={retraitReçu.description}
                proNom={account?.name}
                logoUrl={account?.photo || undefined}
                onClose={() => setRetraitReçu(null)}
              />
            )}

            {/* Formulaire de demande */}
            <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} overflow-hidden`}>
              <div className={`bg-gradient-to-r ${svc.bgGradient} px-5 py-4`}>
                <h2 className="text-white font-bold text-base">{tr("💸 Demande de retrait")}</h2>
                <p className="text-white/70 text-xs mt-0.5">
                  {tr("L'administrateur validera votre demande et vous remettra un reçu")}
                </p>
              </div>
              <div className="p-5 space-y-3">
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-800">
                  {tr("⚠️ Tout retrait doit être approuvé par l'administrateur de la plateforme. Vous recevrez un reçu officiel avec le logo de votre établissement lors de la validation.")}
                </div>

                <ReglesRetrait montant={Number(retraitMontant)} />

                {account?.photo && (
                  <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl border border-gray-100">
                    <img src={account.photo} alt={account.name} className="w-12 h-12 rounded-xl object-cover border border-gray-200" onError={e => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }} />
                    <div>
                      <p className="font-bold text-sm text-gray-900">{account.name}</p>
                      <p className="text-xs text-gray-500">{nomSecteur(account.type)}</p>
                    </div>
                  </div>
                )}

                <input
                  type="number"
                  value={retraitMontant}
                  onChange={e => setRetraitMontant(e.target.value)}
                  placeholder={tr("Montant à retirer en GNF (min 100 000)")}
                  min="100000"
                  className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-blue-400"
                />
                <input
                  type="text"
                  value={retraitCoord}
                  onChange={e => setRetraitCoord(e.target.value)}
                  placeholder={tr("Orange Money ou compte bancaire pour le virement")}
                  className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-blue-400"
                />
                <textarea
                  value={retraitMotif}
                  onChange={e => setRetraitMotif(e.target.value)}
                  placeholder={tr("Motif du retrait (ex: frais de fonctionnement, salaires...)")}
                  rows={2}
                  className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none resize-none"
                />

                {retraitMsg && (
                  <p className={`text-xs font-semibold text-center rounded-lg px-3 py-2 ${retraitMsg.startsWith('✅') ? 'text-green-700 bg-green-50' : 'text-red-600 bg-red-50'}`}>
                    {retraitMsg}
                  </p>
                )}

                <button
                  onClick={soumettreRetrait}
                  disabled={retraitLoading}
                  className={`w-full py-3 rounded-xl text-white font-bold text-sm disabled:opacity-50 ${svc.btnPrimary}`}
                >
                  {retraitLoading ? tr("Envoi en cours...") : tr("📤 Soumettre la demande de retrait")}
                </button>
              </div>
            </div>

            {/* Mes demandes précédentes */}
            <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} overflow-hidden`}>
              <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700">
                <h3 className="font-bold text-gray-900 dark:text-white text-base">{tr("Mes demandes de retrait")}</h3>
              </div>
              <div className="p-5">
                {loadingDemandes ? (
                  <div className="flex justify-center py-6">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
                  </div>
                ) : mesDemandes.length === 0 ? (
                  <p className="text-sm text-gray-400 text-center py-4">{tr("Aucune demande de retrait pour le moment.")}</p>
                ) : (
                  <div className="space-y-3">
                    {mesDemandes.map(d => (
                      <div key={d.id} className="flex items-start gap-3 p-4 rounded-xl border border-gray-100 bg-gray-50">
                        <div className="flex-1">
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-bold text-gray-900 text-sm">{Number(d.montant).toLocaleString()} GNF</span>
                            <span className={`text-xs font-bold rounded-full px-2 py-0.5 ${
                              d.statut === 'valide' ? 'bg-green-100 text-green-700' :
                              d.statut === 'rejete' ? 'bg-red-100 text-red-700' :
                              'bg-amber-100 text-amber-700'
                            }`}>
                              {d.statut === 'valide' ? tr("✅ Validé") : d.statut === 'rejete' ? tr("❌ Rejeté") : tr("⏳ En attente")}
                            </span>
                          </div>
                          {d.motif && <p className="text-xs text-gray-500 mb-1">{d.motif}</p>}
                          {d.coordonneesPaiement && <p className="text-xs text-gray-400">{d.coordonneesPaiement}</p>}
                          {d.raisonRejet && <p className="text-xs text-red-600 mt-1">{tr("Motif rejet :")}{" "}{d.raisonRejet}</p>}
                          {d.valideParNom && d.statut === 'valide' && (
                            <p className="text-xs text-green-600 mt-1">{tr("Validé par")}{" "}{d.valideParNom}</p>
                          )}
                          <p className="text-xs text-gray-300 mt-1">
                            {new Date(d.creeLe).toLocaleDateString(localeDate(), { day: '2-digit', month: 'short', year: 'numeric' })}
                          </p>
                        </div>
                        {d.statut === 'valide' && (
                          <button
                            onClick={() => setRetraitReçu({
                              id: d.receiptRef || d.id,
                              montant: Number(d.montant),
                              date: d.valideAt || d.creeLe,
                              acteurNom: d.ownerNom,
                              beneficiaireNom: d.proAccountName,
                              beneficiaireContact: d.coordonneesPaiement,
                              description: d.motif,
                            })}
                            className="text-xs font-bold text-blue-600 underline flex-shrink-0"
                          >
                            {tr("🧾 Reçu")}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ─────────────────────────────
            ONGLET : MEMBRES (carnet d'accès)
            ───────────────────────────── */}
        {tab === "membres" && hasGestionInterne && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="font-bold text-gray-900 dark:text-gray-100">{tr(memberLabel.tab)}</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {tr("Ajoutez les personnes qui ont accès à votre espace — par NuméroH, téléphone ou QR Code.")}
                </p>
              </div>
              {account.type === 'school' ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => { setAddMemberRole('eleve'); setMemberMsg(''); setShowAddMember(true); }}
                    className={`${svc.btnPrimary} text-white text-xs sm:text-sm font-semibold px-3 sm:px-4 py-2 rounded-xl transition-colors`}
                  >
                    {tr("+ Élève")}
                  </button>
                  <button
                    onClick={() => { setAddMemberRole('parent'); setMemberMsg(''); setShowAddMember(true); }}
                    className="bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 text-xs sm:text-sm font-semibold px-3 sm:px-4 py-2 rounded-xl transition-colors"
                  >
                    {tr("+ Parent")}
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => { setAddMemberRole(memberLabel.defaultRole); setMemberMsg(''); setShowAddMember(true); }}
                  className={`${svc.btnPrimary} text-white text-sm font-semibold px-4 py-2 rounded-xl transition-colors`}
                >
                  {tr("+ Ajouter")}
                </button>
              )}
            </div>

            {memberMsg && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{memberMsg}</p>}

            {membersLoading ? (
              <p className="text-center text-gray-400 dark:text-gray-500 py-8 text-sm">{tr("Chargement...")}</p>
            ) : members.length === 0 ? (
              <div className="text-center py-16">
                <div className="text-5xl mb-3">👥</div>
                <p className="text-gray-500 dark:text-gray-400">{tr(memberLabel.empty)}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {members.map((m) => (
                  <div key={m.id} className={`flex items-center justify-between bg-white dark:bg-gray-800 rounded-xl p-3 ring-1 ${svc.ringColor}`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-full ${svc.lightBg} ${svc.darkBg} flex items-center justify-center text-sm font-bold ${svc.textAccent} flex-shrink-0`}>
                        {(m.prenom?.[0] || m.nom_display?.[0] || "?").toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-gray-100 text-sm truncate">
                          {m.prenom ? `${m.prenom} ${m.nom || ""}`.trim() : (m.nom_display || m.numero_h)}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{ROLE_DISPLAY[m.role] || m.role}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => removeMember(m.id)}
                      className="flex-shrink-0 text-xs text-red-500 hover:text-red-700 font-semibold px-3 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                    >
                      {tr("Retirer")}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════
            ONGLET : MA VITRINE — contrôle total de la gestion publique
            ═══════════════════════════════════════════════════════════════ */}
        {tab === "vitrine" && (
          <div className="space-y-5">
            <button
              onClick={() => setTab("profile")}
              className="text-sm font-medium text-gray-600 dark:text-gray-300 hover:underline"
            >
              {tr("← Paramètres")}
            </button>

            {/* ── SECTION 1 : Informations de base ────────────────────── */}
            <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} overflow-hidden`}>
              <div className={`bg-gradient-to-r ${svc.bgGradient} px-5 py-4 flex items-center justify-between`}>
                <div>
                  <h2 className="text-white font-bold text-base">{tr("📝 Informations de base")}</h2>
                  <p className="text-white/70 text-xs mt-0.5">{tr("Modifiez et publiez vos coordonnées sur votre vitrine")}</p>
                </div>
              </div>
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {[
                    { key: 'name' as const, label: 'Nom de l\'entreprise', placeholder: 'Ex : Boutique Barry & Fils' },
                    { key: 'phone' as const, label: 'Téléphone', placeholder: 'Ex : +224 620 000 000' },
                    { key: 'email' as const, label: 'Email', placeholder: 'Ex : contact@etablissement.com' },
                    { key: 'address' as const, label: 'Adresse (quartier)', placeholder: 'Ex : quartier Almamya' },
                    { key: 'city' as const, label: 'Ville', placeholder: 'Ex : Conakry' },
                    { key: 'country' as const, label: 'Pays', placeholder: tr('Ex : Guinée') },
                  ].map(f => (
                    <div key={f.key}>
                      <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">{tr(f.label)}</label>
                      <input
                        type="text"
                        value={vitrineInfo[f.key]}
                        onChange={e => setVitrineInfo(prev => ({ ...prev, [f.key]: e.target.value }))}
                        placeholder={f.placeholder}
                        className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-offset-0"
                        style={{ '--tw-ring-color': 'currentColor' } as React.CSSProperties}
                      />
                    </div>
                  ))}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">{tr("Description")}</label>
                    <textarea
                      rows={3}
                      value={vitrineInfo.description}
                      onChange={e => setVitrineInfo(prev => ({ ...prev, description: e.target.value }))}
                      placeholder={tr("Décrivez votre activité, vos services, votre mission...")}
                      className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 resize-none"
                    />
                  </div>
                </div>
                {vitrineSuccess && (
                  <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl px-4 py-3 text-green-700 dark:text-green-300 text-sm font-medium">
                    {vitrineSuccess}
                  </div>
                )}
                <button
                  onClick={publishInfo}
                  disabled={vitrineSaving}
                  className={`w-full min-h-[46px] ${svc.btnPrimary} text-white font-bold rounded-xl transition-colors text-sm flex items-center justify-center gap-2 disabled:opacity-60`}
                >
                  {vitrineSaving ? tr("⏳ Publication...") : tr("🚀 Publier les informations sur ma vitrine")}
                </button>
              </div>
            </div>

            {/* ── SECTION 2 : Logo ─────────────────────────────────────── */}
            <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} overflow-hidden`}>
              <div className={`bg-gradient-to-r ${svc.bgGradient} px-5 py-4`}>
                <h2 className="text-white font-bold text-base">{tr("🖼️ Logo & Photo")}</h2>
                <p className="text-white/70 text-xs mt-0.5">{tr("Votre logo affiché sur votre vitrine publique")}</p>
              </div>
              <div className="p-5">
                <div className="flex items-center gap-5">
                  <div className="w-20 h-20 rounded-2xl overflow-hidden flex-shrink-0 bg-gray-100 dark:bg-gray-700 flex items-center justify-center border border-gray-200 dark:border-gray-600">
                    <LogoEtablissement src={account.photo} name={account.name} type={account.type} fontSize={36} />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">{tr("PNG, JPG ou SVG. Mise à jour instantanée partout (gestion, site, application).")}</p>
                    <label className={`cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 ${logoUploading ? 'opacity-60 cursor-not-allowed' : ''} ${svc.btnPrimary} text-white font-semibold rounded-xl text-sm`}>
                      {logoUploading ? tr("⏳ Envoi...") : tr("📷 Changer le logo")}
                      <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} disabled={logoUploading} />
                    </label>
                    {logoSuccess && <p className="text-green-600 dark:text-green-400 text-xs mt-2 font-medium">{tr("✅ Logo publié sur votre vitrine !")}</p>}
                  </div>
                </div>
              </div>
            </div>

            {/* ── SECTION 3 : Services & Spécialités (masqué pour restaurant) ── */}
            {account.type !== 'restaurant' && (
            <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} overflow-hidden`}>
              <div className={`bg-gradient-to-r ${svc.bgGradient} px-5 py-4`}>
                <h2 className="text-white font-bold text-base">{typeInfo.icon}{" "}{tr("Services & Spécialités")}</h2>
                <p className="text-white/70 text-xs mt-0.5">{tr("Ce que vous proposez — visible sur votre vitrine")}</p>
              </div>
              <div className="p-5 space-y-5">
                {/* Services */}
                <div>
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">{tr("Services proposés")}</p>
                  <div className="flex flex-wrap gap-2 mb-3">
                    {editServices.map((s, i) => (
                      <span key={i} className={`flex items-center gap-1.5 px-3 py-1.5 ${svc.badgeBg} text-sm rounded-full font-medium`}>
                        {s}
                        <button onClick={() => setEditServices(prev => prev.filter((_, j) => j !== i))} className="opacity-60 hover:opacity-100 text-base leading-none">×</button>
                      </span>
                    ))}
                    {editServices.length === 0 && <span className="text-sm text-gray-400 italic">{tr("Aucun service — ajoutez-en ci-dessous")}</span>}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newService}
                      onChange={e => setNewService(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && newService.trim()) { setEditServices(prev => [...prev, newService.trim()]); setNewService(''); } }}
                      placeholder={tr("Ajouter un service (Entrée pour valider)")}
                      className="flex-1 border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2"
                    />
                    <button
                      onClick={() => { if (newService.trim()) { setEditServices(prev => [...prev, newService.trim()]); setNewService(''); } }}
                      className={`px-4 py-2 ${svc.btnPrimary} text-white rounded-xl text-sm font-semibold`}
                    >+</button>
                  </div>
                </div>

                {/* Spécialités */}
                <div>
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">{tr("Spécialités")}</p>
                  <div className="flex flex-wrap gap-2 mb-3">
                    {editSpecialties.map((s, i) => (
                      <span key={i} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm rounded-full font-medium">
                        {s}
                        <button onClick={() => setEditSpecialties(prev => prev.filter((_, j) => j !== i))} className="opacity-60 hover:opacity-100 text-base leading-none">×</button>
                      </span>
                    ))}
                    {editSpecialties.length === 0 && <span className="text-sm text-gray-400 italic">{tr("Aucune spécialité")}</span>}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newSpecialty}
                      onChange={e => setNewSpecialty(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && newSpecialty.trim()) { setEditSpecialties(prev => [...prev, newSpecialty.trim()]); setNewSpecialty(''); } }}
                      placeholder={tr("Ajouter une spécialité (Entrée pour valider)")}
                      className="flex-1 border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2"
                    />
                    <button
                      onClick={() => { if (newSpecialty.trim()) { setEditSpecialties(prev => [...prev, newSpecialty.trim()]); setNewSpecialty(''); } }}
                      className={`px-4 py-2 ${svc.btnPrimary} text-white rounded-xl text-sm font-semibold`}
                    >+</button>
                  </div>
                </div>

                {servicesSuccess && (
                  <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl px-4 py-3 text-green-700 dark:text-green-300 text-sm font-medium">
                    {tr("✅ Services publiés sur votre vitrine !")}
                  </div>
                )}
                <button
                  onClick={publishServices}
                  disabled={servicesSaving}
                  className={`w-full min-h-[46px] ${svc.btnPrimary} text-white font-bold rounded-xl transition-colors text-sm flex items-center justify-center gap-2 disabled:opacity-60`}
                >
                  {servicesSaving ? tr("⏳ Publication...") : tr("🚀 Publier les services sur ma vitrine")}
                </button>
              </div>
            </div>
            )}

            {/* Restaurant → renvoi vers l'onglet Mon Menu pour le catalogue */}
            {account.type === 'restaurant' && (
              <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} overflow-hidden`}>
                <div className={`bg-gradient-to-r ${svc.bgGradient} px-5 py-4`}>
                  <h2 className="text-white font-bold text-base">{tr("🍽️ Catalogue & Menu")}</h2>
                  <p className="text-white/70 text-xs mt-0.5">{tr("Gérez vos plats depuis l'onglet dédié")}</p>
                </div>
                <div className="p-5 flex items-center gap-4">
                  <span className="text-4xl">🍽️</span>
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-1">{tr("Votre menu est géré dans l'onglet \"Mon Menu\"")}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{tr("Ajoutez, modifiez ou retirez vos plats depuis cet onglet — vos clients verront votre menu à jour en temps réel sur votre vitrine.")}</p>
                    <button
                      onClick={() => setTab('menu')}
                      className={`inline-flex items-center gap-2 px-4 py-2 ${svc.btnPrimary} text-white font-semibold rounded-xl text-sm`}
                    >
                      {tr("🍽️ Gérer mon menu")}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── SECTION 4 : Publications / Annonces ──────────────────── */}
            <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} overflow-hidden`}>
              <div className={`bg-gradient-to-r ${svc.bgGradient} px-5 py-4 flex items-center justify-between`}>
                <div>
                  <h2 className="text-white font-bold text-base">{tr("📢 Publications & Annonces")}</h2>
                  <p className="text-white/70 text-xs mt-0.5">{tr("Publiez vos produits, promos, infos — vos clients les verront sur votre vitrine")}</p>
                </div>
                <button
                  onClick={() => setShowAddPub(!showAddPub)}
                  className="bg-white/20 hover:bg-white/30 text-white font-semibold px-4 py-2 rounded-xl text-sm transition-colors"
                >
                  {showAddPub ? tr("✕ Annuler") : tr("+ Nouvelle publication")}
                </button>
              </div>

              <div className="p-5 space-y-4">
                {/* Formulaire nouvelle publication */}
                {showAddPub && (
                  <div className={`${svc.lightBg} ${svc.darkBg} border ${svc.accentBorder} rounded-2xl p-4 space-y-3`}>
                    <p className="text-sm font-bold text-gray-800 dark:text-gray-200">{tr("Nouvelle publication")}</p>

                    {/* Type */}
                    <div>
                      <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1 block">{tr("Type")}</label>
                      <select
                        value={newPub.type}
                        onChange={e => setNewPub(prev => ({ ...prev, type: e.target.value }))}
                        className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2"
                      >
                        <option value="annonce">{tr("📢 Annonce")}</option>
                        <option value="produit">{tr("📦 Produit")}</option>
                        <option value="service">{tr("🛠️ Service")}</option>
                        <option value="promotion">{tr("🎉 Promotion")}</option>
                        <option value="evenement">{tr("📅 Événement")}</option>
                        <option value="info">{tr("ℹ️ Information")}</option>
                      </select>
                    </div>

                    {/* Titre */}
                    <div>
                      <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1 block">{tr("Titre *")}</label>
                      <input
                        type="text"
                        value={newPub.titre}
                        onChange={e => setNewPub(prev => ({ ...prev, titre: e.target.value }))}
                        placeholder={tr("Ex : Promotion sur les consultations, Nouveau produit en stock...")}
                        className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2"
                      />
                    </div>

                    {/* Contenu */}
                    <div>
                      <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1 block">{tr("Description")}</label>
                      <textarea
                        rows={3}
                        value={newPub.contenu}
                        onChange={e => setNewPub(prev => ({ ...prev, contenu: e.target.value }))}
                        placeholder={tr("Détails de votre publication...")}
                        className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 resize-none"
                      />
                    </div>

                    {/* Prix + Disponible — masqué si vidéo (le prix est dans la vidéo) */}
                    {!newPub.video && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1 block">{tr("Prix (optionnel)")}</label>
                          <input
                            type="text"
                            value={newPub.prix}
                            onChange={e => setNewPub(prev => ({ ...prev, prix: e.target.value }))}
                            placeholder={tr("Ex : 50 000 GNF")}
                            className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2"
                          />
                        </div>
                        <div className="flex flex-col justify-end">
                          <label className="flex items-center gap-2 cursor-pointer pb-2">
                            <input
                              type="checkbox"
                              checked={newPub.disponible}
                              onChange={e => setNewPub(prev => ({ ...prev, disponible: e.target.checked }))}
                              className="w-4 h-4 rounded"
                            />
                            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{tr("Disponible maintenant")}</span>
                          </label>
                        </div>
                      </div>
                    )}
                    {newPub.video && (
                      <label className="flex items-center gap-2 cursor-pointer pb-1">
                        <input
                          type="checkbox"
                          checked={newPub.disponible}
                          onChange={e => setNewPub(prev => ({ ...prev, disponible: e.target.checked }))}
                          className="w-4 h-4 rounded"
                        />
                        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{tr("Disponible maintenant")}</span>
                      </label>
                    )}

                    {/* Photo OU Vidéo (mutuellement exclusifs) */}
                    <div>
                      <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2 block">{tr("Photo ou Vidéo (optionnel)")}</label>

                      {/* Aperçu image */}
                      {newPub.image && (
                        <div className="flex items-center gap-3 mb-2">
                          <img src={apercuPhoto(newPub.image)} alt={tr("aperçu")} className="w-16 h-16 object-cover rounded-xl border border-gray-200" />
                          <button onClick={() => setNewPub(prev => ({ ...prev, image: null }))} className="text-red-500 text-sm font-medium hover:text-red-700">{tr("✕ Supprimer")}</button>
                        </div>
                      )}

                      {/* Aperçu vidéo */}
                      {newPub.video && (
                        <div className="flex items-center gap-3 mb-2">
                          <video src={newPub.video} className="w-24 h-16 object-cover rounded-xl border border-gray-200" muted playsInline preload="metadata" />
                          <div>
                            <p className="text-xs text-gray-500 mb-1">{tr("📹 Vidéo prête (max 30s)")}</p>
                            <button onClick={() => setNewPub(prev => ({ ...prev, video: null }))} className="text-red-500 text-sm font-medium hover:text-red-700">{tr("✕ Supprimer")}</button>
                          </div>
                        </div>
                      )}

                      {/* Boutons ajout (masqués si déjà un média) */}
                      {!newPub.image && !newPub.video && (
                        <div className="flex gap-3 flex-wrap">
                          <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl text-sm text-gray-500 hover:border-gray-400 transition-colors">
                            {tr("📷 Ajouter une photo")}
                            <input type="file" accept="image/*" className="hidden" onChange={handlePubImage} />
                          </label>
                          <label className={`cursor-pointer inline-flex items-center gap-2 px-4 py-2 border-2 border-dashed border-purple-300 dark:border-purple-700 rounded-xl text-sm text-purple-600 dark:text-purple-400 hover:border-purple-400 transition-colors ${pubVideoLoading ? 'opacity-50 pointer-events-none' : ''}`}>
                            {pubVideoLoading ? tr("⏳ Chargement...") : tr("📹 Ajouter une vidéo (max 30s)")}
                            <input type="file" accept="video/*" className="hidden" onChange={handlePubVideo} disabled={pubVideoLoading} />
                          </label>
                        </div>
                      )}
                      {newPub.video && (
                        <p className="text-xs text-purple-500 dark:text-purple-400 mt-1">{tr("💡 Avec une vidéo, le prix n'est pas nécessaire — dites-le dans la vidéo !")}</p>
                      )}
                    </div>

                    {/* Bouton publier */}
                    <button
                      onClick={addPublication}
                      disabled={pubSaving || !newPub.titre.trim()}
                      className={`w-full min-h-[46px] ${svc.btnPrimary} text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-60`}
                    >
                      {pubSaving ? tr("⏳ Publication en cours...") : tr("🚀 Publier maintenant")}
                    </button>
                  </div>
                )}

                {pubSuccess && (
                  <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl px-4 py-3 text-green-700 dark:text-green-300 text-sm font-medium">
                    {tr("✅ Publication publiée sur votre vitrine !")}
                  </div>
                )}

                {/* Liste des publications */}
                {pubsLoading ? (
                  <div className="text-center py-8 text-gray-400 text-sm">{tr("⏳ Chargement...")}</div>
                ) : publications.length === 0 ? (
                  <div className="text-center py-10">
                    <div className="text-5xl mb-3">📭</div>
                    <p className="text-gray-500 dark:text-gray-400 text-sm">{tr("Aucune publication pour l'instant")}</p>
                    <p className="text-gray-400 dark:text-gray-500 text-xs mt-1">{tr("Publiez vos produits, promotions et annonces ci-dessus")}</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{tr(publications.length > 1 ? "{n} publications" : "{n} publication", { n: publications.length })}</p>
                    {publications.map(pub => (
                      <div key={pub.id} className={`border ${pub.disponible ? 'border-gray-200 dark:border-gray-700' : 'border-gray-100 dark:border-gray-800 opacity-60'} rounded-2xl p-4`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap mb-1">
                              <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${svc.badgeBg}`}>
                                {{annonce:'📢',produit:'📦',service:'🛠️',promotion:'🎉',evenement:'📅',info:'ℹ️'}[pub.type as string] || '📝'} {pub.type}
                              </span>
                              <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${pub.disponible ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'}`}>
                                {pub.disponible ? tr("✅ Disponible") : tr("🔴 Indisponible")}
                              </span>
                            </div>
                            <p className="font-bold text-gray-900 dark:text-gray-100 text-sm truncate">{pub.titre}</p>
                            {pub.contenu && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-2">{pub.contenu}</p>}
                            {pub.prix && <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 mt-1">💰 {pub.prix}</p>}
                            <p className="text-xs text-gray-400 mt-1">{new Date(pub.createdAt || pub.created_at).toLocaleDateString(localeDate())}</p>
                          </div>
                          {pub.video && (
                            <video src={pub.video} className="w-20 h-16 object-cover rounded-xl flex-shrink-0 border border-purple-200 dark:border-purple-700" muted playsInline preload="metadata" />
                          )}
                          {!pub.video && pub.image && (
                            <img src={pub.image} alt={pub.titre} className="w-16 h-16 object-cover rounded-xl flex-shrink-0 border border-gray-200 dark:border-gray-700" />
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2 mt-3">
                          <button
                            onClick={() => toggleDisponible(pub)}
                            className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-colors ${pub.disponible ? 'border-orange-300 text-orange-600 hover:bg-orange-50 dark:text-orange-400 dark:border-orange-700 dark:hover:bg-orange-900/20' : 'border-green-300 text-green-600 hover:bg-green-50 dark:text-green-400 dark:border-green-700 dark:hover:bg-green-900/20'}`}
                          >
                            {pub.disponible ? tr("🔴 Marquer indisponible") : tr("✅ Marquer disponible")}
                          </button>
                          <button
                            onClick={() => deletePublication(pub.id)}
                            className="px-4 py-2 rounded-xl text-xs font-semibold border border-red-200 text-red-500 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20 transition-colors"
                          >
                            {tr("🗑️ Supprimer")}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

          </div>
        )}

        {/* ─────────────────────────────────────────────
            ONGLET : MON PROFIL
            ───────────────────────────── */}
        {tab === "profile" && (
          <div>
            <PositionEtablissement
              compte={account}
              onEnregistre={(c) => setAccount(prev => prev ? { ...prev, latitude: c.latitude, longitude: c.longitude, repere: c.repere, photoFacade: c.photoFacade, positionAVerifier: c.positionAVerifier } : prev)}
            />
            <ReglagesCreneaux key={account.id} proId={account.id} bouton={svc.btnPrimary} />
            {/* Essai gratuit — affiché ici pour ne pas surcharger la page */}
            {account.isTrial && account.subscriptionStatus === "active" && account.subscriptionValidUntil && (() => {
            const expiry = new Date(account.subscriptionValidUntil);
            const now = new Date();
            const daysLeft = Math.max(0, Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
            const isUrgent = daysLeft <= 14;
            return (
              <div className={`${isUrgent ? "bg-orange-50 border-orange-300" : "bg-amber-50 border-amber-200"} border rounded-2xl px-4 py-3 mb-4`}>
                <div className="flex items-center gap-3">
                  <span className="text-xl flex-shrink-0">{isUrgent ? "⚠️" : "🎁"}</span>
                  <div className="flex-1 min-w-0">
                    <span className={`font-bold text-sm ${isUrgent ? "text-orange-800" : "text-amber-800"}`}>
                      {isUrgent ? tr("Essai gratuit — plus que {n} jour(s) !", { n: daysLeft }) : tr("Essai gratuit — {n} jours restants", { n: daysLeft })}
                    </span>
                    <span className={`ml-2 text-xs ${isUrgent ? "text-orange-600" : "text-amber-600"}`}>
                      {isUrgent
                        ? tr("Contactez l'administrateur pour continuer sans interruption.")
                        : hasGestionInterne
                        ? tr("Visibilité, rendez-vous et gestion interne inclus jusqu'au {date}.", { date: expiry.toLocaleDateString(localeDate()) })
                        : tr("Visibilité et rendez-vous inclus jusqu'au {date}.", { date: expiry.toLocaleDateString(localeDate()) })}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}
            <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ${svc.ringColor} overflow-hidden`}>
              {/* En-tête unique */}
              <div className={`bg-gradient-to-r ${svc.bgGradient} px-5 py-4`}>
                <h2 className="text-white font-bold text-base">{tr("Mon profil")}</h2>
                <p className="text-white/70 text-xs mt-0.5">{tr("Vos coordonnées et logo visibles par les utilisateurs")}</p>
              </div>

              <div className="p-5 space-y-6">
                {/* Logo */}
                <div className="flex flex-col sm:flex-row items-center gap-5">
                  <div className="w-24 h-24 rounded-2xl overflow-hidden flex-shrink-0 bg-gray-100 dark:bg-gray-700 flex items-center justify-center shadow-inner border border-gray-200 dark:border-gray-600">
                    <LogoEtablissement src={account.photo} name={account.name} type={account.type} fontSize={44} />
                  </div>
                  <div className="flex-1 w-full">
                    <p className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">{tr("Logo de l'établissement")}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                      {tr("Apparaît dans votre dashboard et sur votre fiche publique. PNG, JPG ou SVG recommandé.")}
                    </p>
                    <label className={`cursor-pointer inline-flex items-center gap-2 min-h-[40px] px-4 py-2 ${logoUploading ? "opacity-60 cursor-not-allowed" : ""} ${svc.btnPrimary} text-white font-semibold rounded-xl transition-colors text-sm`}>
                      {logoUploading ? tr("⏳ Envoi en cours...") : tr("📷 Choisir un logo")}
                      <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} disabled={logoUploading} />
                    </label>
                    {logoSuccess && (
                      <p className="text-green-600 dark:text-green-400 text-xs mt-2 font-medium">{tr("✅ Logo mis à jour")}</p>
                    )}
                  </div>
                </div>

                <hr className="border-gray-100 dark:border-gray-700" />

                {/* Informations */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {[
                    { label: "Adresse (quartier)", value: account.address },
                    { label: "Ville",     value: account.city },
                    { label: "Pays",      value: account.country },
                    { label: "Téléphone", value: account.phone },
                    { label: "Email",     value: account.email },
                    {
                      label: "Statut",
                      value: account.status === "approved"
                        ? tr("✅ Vérifié et actif")
                        : account.status === "pending"
                        ? "⏳ En attente de vérification"
                        : "❌ " + account.status,
                    },
                  ].map((f) => (
                    <div key={f.label}>
                      <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">{tr(f.label)}</p>
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        {f.value || <span className="text-gray-400 italic">{tr("Non renseigné")}</span>}
                      </p>
                    </div>
                  ))}
                  <div className="sm:col-span-2">
                    <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">{tr("Description")}</p>
                    <p className="text-sm text-gray-900 dark:text-gray-100">
                      {account.description || <span className="text-gray-400 italic">{tr("Non renseigné")}</span>}
                    </p>
                  </div>
                </div>

                {/* Services & Spécialités */}
                {(account.services?.length > 0 || account.specialties?.length > 0) && (
                  <>
                    <hr className="border-gray-100 dark:border-gray-700" />
                    <div>
                      <p className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3 flex items-center gap-2">
                        {typeInfo.icon}{" "}{tr("Services & Spécialités")}
                      </p>
                      {account.services?.length > 0 && (
                        <div className="mb-4">
                          <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2">{tr("Services proposés")}</p>
                          <div className="flex flex-wrap gap-2">
                            {libellesServices(account.services).map((s, i) => (
                              <span key={i} className={`px-3 py-1.5 ${svc.badgeBg} text-sm rounded-full font-medium`}>{s}</span>
                            ))}
                          </div>
                        </div>
                      )}
                      {account.specialties?.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2">{tr("Spécialités")}</p>
                          <div className="flex flex-wrap gap-2">
                            {account.specialties.map((s, i) => (
                              <span key={i} className="px-3 py-1.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm rounded-full font-medium">{s}</span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Moftal Pay — tous les secteurs, formule Gestion Interne */}
                {showMoftalPay && (
                  <>
                    <hr className="border-gray-100 dark:border-gray-700" />
                    <div className="flex items-start gap-4 bg-teal-50 dark:bg-teal-900/20 rounded-xl p-4">
                      <span className="text-3xl flex-shrink-0">💳</span>
                      <div className="flex-1">
                        <p className="font-bold text-teal-900 dark:text-teal-200 text-sm mb-1">{tr("Moftal Pay")}</p>
                        <p className="text-xs text-teal-700 dark:text-teal-400 mb-3">
                          {account.type === 'clinic'
                            ? tr("Recevez des paiements de familles et gérez votre Moftal Pay depuis une seule interface.")
                            : tr("Encaissez les paiements de vos clients familles et suivez votre Moftal Pay facilement.")}
                        </p>
                        <button
                          onClick={() => navigate(`/moftal-pay-pro?compte=${account.id}`)}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-white text-xs font-bold"
                          style={{ background: 'linear-gradient(135deg,#1a8f1a,#0891b2)' }}
                        >
                          {tr("💰 Accéder à Moftal Pay")}
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {/* Bouton modifier — envoie vers l'onglet Vitrine, qui publie
                    réellement les modifications (InscriptionPro ne sait pas
                    éditer un compte existant, il ne fait que créer). */}
                <button
                  onClick={() => setTab('vitrine')}
                  className={`w-full min-h-[48px] px-5 py-3 ${svc.btnPrimary} text-white font-semibold rounded-xl transition-colors text-sm flex items-center justify-center gap-2`}
                >
                  {tr("✏️ Modifier mes informations")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ══════════════════════════════════════════
          MODAL : AJOUTER UN MEMBRE (carnet d'accès)
          ══════════════════════════════════════════ */}
      {showAddMember && (
        <AddPersonModal
          title={tr("Trouver la personne à ajouter")}
          myNumeroH={userData?.numeroH}
          myPrenom={userData?.prenom}
          myNom={userData?.nomFamille}
          onSelect={(numeroH) => addMember(numeroH, addMemberRole)}
          onClose={() => setShowAddMember(false)}
        />
      )}

      {/* ══════════════════════════════════════════
          MODAL : REFUS AVEC RAISON
          ══════════════════════════════════════════ */}
      {rejectId && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 w-full max-w-md shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center text-xl">
                ❌
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">{annuleAccepte ? tr("Annuler ce rendez-vous") : tr("Refuser la demande")}</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">{tr("Indiquez une raison au client (optionnel)")}</p>
              </div>
            </div>

            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={tr("Ex : Créneau non disponible, service non couvert, veuillez recontacter...")}
              rows={3}
              className="w-full border border-gray-200 dark:border-gray-600 rounded-xl p-3 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 placeholder-gray-400 resize-none focus:outline-none focus:ring-2 focus:ring-red-400 mb-4"
            />

            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => { setRejectId(null); setRejectReason(""); }}
                className="flex-1 min-h-[44px] px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 font-medium rounded-xl transition-colors"
              >
                {annuleAccepte ? tr("Retour") : tr("Annuler")}
              </button>
              <button
                onClick={handleReject}
                disabled={actionLoading === rejectId}
                className="flex-1 min-h-[44px] px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold rounded-xl transition-colors"
              >
                {actionLoading === rejectId ? tr("⏳ Envoi...") : annuleAccepte ? tr("❌ Confirmer l'annulation") : tr("❌ Confirmer le refus")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════
          MODAL : RÉPONSE VIDÉO (file input)
          ══════════════════════════════════════════ */}
      {responseVideoId && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 max-w-md w-full shadow-2xl">

            <h3 className="text-base font-bold text-gray-900 dark:text-gray-100 mb-1">
              {tr("📹 Réponse vidéo au patient")}
            </h3>

            {/* Inputs cachés */}
            <input
              ref={proCaptureRef}
              type="file"
              accept="video/*"
              capture="user"
              style={{ display: "none" }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleProVideoFile(f); e.target.value = ""; }}
            />
            <input
              ref={proGalleryRef}
              type="file"
              accept="video/*"
              style={{ display: "none" }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleProVideoFile(f); e.target.value = ""; }}
            />

            {videoSent ? (
              <div className="text-center py-6">
                <div className="text-5xl mb-3">✅</div>
                <p className="text-green-600 dark:text-green-400 font-semibold">{tr("Vidéo envoyée au patient !")}</p>
                <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">{tr("Le rendez-vous a été accepté")}</p>
              </div>
            ) : proVideoPreview ? (
              <div className="space-y-4 mt-3">
                <video src={apercuFichier(proVideoPreview)} controls playsInline className="w-full rounded-xl bg-black" />
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={sendProVideo}
                    className="flex-1 min-h-[44px] px-4 py-2 bg-green-600 hover:bg-green-700 text-white font-semibold rounded-xl transition-colors"
                  >
                    {tr("✅ Envoyer au patient")}
                  </button>
                  <button
                    onClick={() => {
                      setProVideoFile(null);
                      if (proVideoPreview) URL.revokeObjectURL(proVideoPreview);
                      setProVideoPreview(null);
                    }}
                    className="flex-1 min-h-[44px] px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 font-semibold rounded-xl transition-colors"
                  >
                    {tr("🔄 Recommencer")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 mt-4">
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {tr("Filmez ou importez votre vidéo de réponse au patient (30 s recommandé).")}
                </p>
                <button
                  onClick={() => proCaptureRef.current?.click()}
                  className="w-full min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors"
                >
                  <span>📷</span>{" "}{tr("Filmer maintenant")}
                </button>
                <button
                  onClick={() => proGalleryRef.current?.click()}
                  className="w-full min-h-[44px] px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors"
                >
                  <span>🎞️</span>{" "}{tr("Choisir depuis la galerie")}
                </button>
              </div>
            )}

            {!videoSent && (
              <button
                onClick={() => { setResponseVideoId(null); setVideoSent(false); setProVideoFile(null); if (proVideoPreview) URL.revokeObjectURL(proVideoPreview); setProVideoPreview(null); }}
                className="w-full min-h-[44px] mt-3 px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 font-medium rounded-xl transition-colors"
              >
                {tr("Annuler")}
              </button>
            )}
            {videoSent && (
              <button
                onClick={() => { setResponseVideoId(null); setVideoSent(false); }}
                className="w-full min-h-[44px] mt-3 px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 font-medium rounded-xl transition-colors"
              >
                {tr("Fermer")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
