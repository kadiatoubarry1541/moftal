import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import MesLieuxDeTravail from "../components/MesLieuxDeTravail";
import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { getSessionUser, isAdmin } from "../utils/auth";
import Activite from "./Activite";
import { AddPersonModal } from "../components/AddPersonModal";
import PaymentModal from "../components/PaymentModal";
import LogoEtablissement from "../components/LogoEtablissement";
import { demanderCodeOuverture } from "../utils/codeOuverture";
import { cheminConnexion } from "../utils/connexionRetour";
import { PublierModal, ProfilModalComp, OffreGestionInterne, type PublishModal, type ProfilModal } from "../components/EspaceProModals";
import { ADMIN_SERVICES, DEFAULT_PUB_FORM, getTypeInfo } from "../components/espaceProTypes";
import { CommandesRecues } from "../components/CommanderProduit";
import type { AccesGestionInterne, CompteProfessionnel, ProfilAffiche, PublicationPro, TenantGestion } from "../types/pro";

// En prod, frontend et backend sont sur des domaines différents : un chemin relatif
// "/api/..." atterrit sur le frontend lui-même (et échoue silencieusement). L'URL doit
// donc toujours passer par cette base. Le littéral "http://localhost:5002" est remplacé
// par la vraie URL du backend au build (voir vite.config.ts, replaceLocalhostPlugin).
const API = (import.meta.env.VITE_API_URL || "http://localhost:5002").replace(/\/api\/?$/, "");

// Logo de l'établissement (logo enregistré, sinon celui servi par le serveur) en entier ;
// s'il est illisible : l'initiale de l'établissement — jamais un emoji à sa place.
function LogoCompte({ tenantCode, logoUrl, name, type, size, radius }: {
  tenantCode?: string; logoUrl?: string | null; name?: string; type?: string; size: number; radius: number;
}) {
  const src = logoUrl || (tenantCode ? `${API}/api/professionals/tenant-icon/${encodeURIComponent(tenantCode)}?fallback=none` : null);
  return (
    <div style={{ width:size, height:size, borderRadius:radius, overflow:"hidden", flexShrink:0, border:"1px solid #e2e8f0" }}>
      <LogoEtablissement src={src} name={name} type={type} fontSize={Math.round(size * 0.45)} radius={radius} />
    </div>
  );
}

// La formule de CE compte inclut-elle la Gestion Interne (site client, connexion de clients) ?
// 'visibility' = Visibilité + Rendez-vous : non, sauf Gestion Interne payée en cours.
function compteAvecGestion(a: CompteProfessionnel | null | undefined): boolean {
  if (a?.planType !== "visibility") return true;
  const fin = a?.gestionInterneValidUntil ? new Date(a.gestionInterneValidUntil) : null;
  return !!fin && fin.getTime() > Date.now();
}

// ─── COMPOSANT PRINCIPAL ──────────────────────────────────────────────────────

export default function GestionInterne() {
  const navigate = useNavigate();
  const location = useLocation();

  const [accounts, setAccounts]         = useState<CompteProfessionnel[]>([]);
  const [adminTenants, setAdminTenants] = useState<TenantGestion[]>([]);
  const [loading, setLoading]           = useState(true);
  // Échec du chargement des comptes : ce n'est PAS « aucun compte » → on propose de réessayer.
  const [erreurComptes, setErreurComptes] = useState(false);
  const [search, setSearch]             = useState("");
  const [accesGI, setAccesGI]           = useState<AccesGestionInterne | null>(null);
  const [payGILoading] = useState(false);
  const [showGIPayment, setShowGIPayment] = useState(false);
  const [periodeGI, setPeriodeGI] = useState<"mois" | "troisMois" | "an" | "vie">("mois");
  const [regul, setRegul] = useState<{ moisDus: number; montant: number } | null>(null);
  const [showRegulPayment, setShowRegulPayment] = useState(false);
  const [showPaywall, setShowPaywall]   = useState(false);
  const [tabOverride, setTabOverride]   = useState<"pro" | "activite" | null>(null);
  const [connectModal, setConnectModal] = useState<{ accountId: string; name: string } | null>(null);

  // Modals publication et profil
  const [publishModal, setPublishModal] = useState<PublishModal | null>(null);
  const [profilModal, setProfilModal]   = useState<ProfilModal | null>(null);

  const { tr } = useTraduction();
  const currentUser = getSessionUser();
  const userIsAdmin = isAdmin(currentUser);
  const token       = localStorage.getItem("token") || "";

  // Lire ?tab= depuis l'URL
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const urlTab = params.get("tab");
    if (urlTab === "pro") setTabOverride("pro");
    else if (urlTab === "activite") setTabOverride("activite");
  }, [location.search]);

  useEffect(() => {
    if (!currentUser) { navigate(cheminConnexion(), { replace: true }); return; }

    const myAccountsPromise = chargerComptes();

    const accesPromise = !userIsAdmin
      ? fetch(`${API}/api/payment/acces-gestion-interne`, { headers: { Authorization: `Bearer ${token}` } })
          .then(r => r.json()).then(d => { if (d.success) setAccesGI(d); }).catch(() => {})
      : Promise.resolve();

    const adminTenantsPromise = userIsAdmin
      ? fetch(`${API}/api/professionals/admin/tenants`, { headers: { Authorization: `Bearer ${token}` } })
          .then(r => r.json()).then(data => { if (data.success) setAdminTenants(data.tenants || []); }).catch(() => {})
      : Promise.resolve();

    Promise.all([myAccountsPromise, accesPromise, adminTenantsPromise]).finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, []);

  function chargerComptes() {
    setErreurComptes(false);
    return fetch(`${API}/api/professionals/my-accounts`, {
      headers: { Authorization: `Bearer ${token}` }
    }).then(r => r.json()).then(data => {
      if (!data?.success) throw new Error(trHors(data?.message || "Chargement impossible"));
      setAccounts((data.accounts || []).filter((a: CompteProfessionnel) => a.status === "approved"));
    }).catch(() => { setErreurComptes(true); });
  }

  // Compte bloqué (3 mois d'impayé) : charger le montant à régulariser (tous les mois consommés)
  useEffect(() => {
    if (accesGI?.mode === "bloque" && accesGI?.proId) {
      fetch(`${API}/api/payment/prix-regularisation?proId=${accesGI.proId}`, { headers: { Authorization: `Bearer ${token}` } })
        .then(r => r.json())
        .then(d => { if (d.success && d.bloque) setRegul({ moisDus: d.moisDus, montant: d.montant }); })
        .catch(() => {});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [accesGI?.mode, accesGI?.proId]);

  // Formule complète : « Espace Pro » ouvre directement la gestion interne complète
  // (un seul établissement, ou celui demandé par ?ouvrir=), sans page intermédiaire.
  const [ouvertureDirecte, setOuvertureDirecte] = useState(false);
  useEffect(() => {
    if (loading || userIsAdmin || ouvertureDirecte) return;
    const params = new URLSearchParams(location.search);
    if (params.get("tab") !== "pro") return;
    // ?ouvrir=<id> : un établissement précis (ex. venu de la page Rendez-vous)
    const cible = params.get("ouvrir")
      ? accounts.find(a => String(a.id) === params.get("ouvrir"))
      : (accounts.length === 1 ? accounts[0] : undefined);
    if (!cible || !accesGI) return;
    if (accesGI.mode === "visibilite" || accesGI.mode === "bloque" || !accesGI.aAcces) return;
    if (cible.subscriptionStatus === "blocked") return;
    setOuvertureDirecte(true);
    // Si l'ouverture échoue (erreur déjà affichée), on montre la page normale.
    ouvrirGestion(cible, true).then(ok => { if (!ok) setOuvertureDirecte(false); });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [loading, accounts, accesGI, location.search]);

  // ─── FONCTIONS PAIEMENT ─────────────────────────────────────────────────────

  const purposeMapGI = { mois: "gestion_mois", troisMois: "gestion_3mois", an: "gestion_an", vie: "gestion_interne_vie" } as const;
  const prixMapGI = () => ({ mois: accesGI?.prixMois, troisMois: accesGI?.prixTroisMois, an: accesGI?.prixAn, vie: accesGI?.prixVie });

  function payerGestionInterne(periode: "mois" | "troisMois" | "an" | "vie") {
    setPeriodeGI(periode);
    setShowGIPayment(true);
  }

  // ─── NAVIGATION VERS GESTION EXTERNE ────────────────────────────────────────

  // remplacer = true : la page intermédiaire ne reste pas dans l'historique (le
  // bouton retour ne la ramène pas).
  // La session n'est jamais mise dans l'adresse : un code à usage unique la remplace.
  async function ouvrirGestionUrl(path: string, tenantCode: string, remplacer = false) {
    const code = await demanderCodeOuverture();
    const url = `https://gestions.moftal.com/${path}/${tenantCode}${code ? `?_c=${code}` : ""}`;
    if (remplacer) window.location.replace(url);
    else window.location.href = url;
  }

  async function ouvrirGestion(account: CompteProfessionnel, remplacer = false): Promise<boolean> {
    // Accès de CET établissement (formule et abonnement propres à chaque compte pro)
    let accesCompte = accesGI;
    if (!userIsAdmin && account?.tenant_code) {
      accesCompte = await fetch(`${API}/api/payment/acces-gestion-interne?tenantCode=${encodeURIComponent(account.tenant_code)}`, { headers: { Authorization: `Bearer ${token}` } })
        .then(r => r.json()).then(d => (d.success ? d : accesGI)).catch(() => accesGI);
    }
    if (accesCompte?.mode === "visibilite") { navigate(`/espace-pro/${account.id}`); return true; }
    if (accesCompte && !accesCompte.aAcces) {
      alert(tr("Votre essai gratuit est terminé. Achetez l'accès ci-dessous pour continuer."));
      return false;
    }
    const info = getTypeInfo(account.type);
    if (account.tenant_code) { ouvrirGestionUrl(info.path, account.tenant_code, remplacer); return true; }
    try {
      const r = await fetch(`${API}/api/professionals/${account.id}/ensure-tenant`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      const d = await r.json();
      if (d.success && d.tenantCode) { ouvrirGestionUrl(info.path, d.tenantCode, remplacer); return true; }
      alert(trHors(d.message || "Impossible d'activer la gestion interne."));
    } catch { alert(tr("Erreur de connexion.")); }
    return false;
  }


  // ─── FONCTIONS PUBLICATION ───────────────────────────────────────────────────

  async function fetchPubs(accountId: string): Promise<PublicationPro[]> {
    try {
      const r = await fetch(`${API}/api/pro-vitrine/${accountId}/publications`);
      const d = await r.json();
      return d.publications || [];
    } catch { return []; }
  }

  async function openPublishModal(params: { accountId?: string; tenantCode: string; name: string; currentData?: ProfilAffiche }) {
    const { tenantCode, name } = params;
    let accountId = params.accountId;

    if (!accountId) {
      // Fetch via tenant code (cas admin sans accountId direct)
      setPublishModal({ accountId: "", tenantCode, name, form: { ...DEFAULT_PUB_FORM }, pubs: [], step: "loading" });
      try {
        const r = await fetch(`${API}/api/pro-vitrine/by-tenant/${tenantCode}/account`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const d = await r.json();
        if (!d.success || !d.account?.id) {
          alert(trHors(d.message || "Impossible de récupérer le compte."));
          setPublishModal(null); return;
        }
        accountId = d.account.id;
      } catch { alert(tr("Erreur de connexion.")); setPublishModal(null); return; }
    }

    const pubs = await fetchPubs(accountId);
    setPublishModal({ accountId, tenantCode, name, form: { ...DEFAULT_PUB_FORM }, pubs, step: "ready" });
  }

  async function submitPublication() {
    if (!publishModal?.accountId || !publishModal.form.titre.trim()) return;
    setPublishModal(prev => prev ? { ...prev, step: "saving" } : null);
    try {
      const r = await fetch(`${API}/api/pro-vitrine/${publishModal.accountId}/publications`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(publishModal.form)
      });
      const d = await r.json();
      if (d.success) {
        const pubs = await fetchPubs(publishModal.accountId);
        setPublishModal(prev => prev ? { ...prev, step: "ready", form: { ...DEFAULT_PUB_FORM }, pubs } : null);
      } else {
        alert(trHors(d.message || "Erreur lors de la publication."));
        setPublishModal(prev => prev ? { ...prev, step: "ready" } : null);
      }
    } catch { alert(tr("Erreur de connexion.")); setPublishModal(prev => prev ? { ...prev, step: "ready" } : null); }
  }

  async function deletePublication(pubId: string) {
    if (!publishModal?.accountId) return;
    try {
      const r = await fetch(`${API}/api/pro-vitrine/${publishModal.accountId}/publications/${pubId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      const d = await r.json();
      if (d.success) setPublishModal(prev => prev ? { ...prev, pubs: prev.pubs.filter(p => p.id !== pubId) } : null);
      else alert(trHors(d.message || "Erreur lors de la suppression."));
    } catch { alert(tr("Erreur de connexion.")); }
  }

  // ─── FONCTIONS PROFIL ────────────────────────────────────────────────────────

  function openProfilModal(params: { accountId: string; tenantCode: string; name: string; currentData?: ProfilAffiche }) {
    const { accountId, tenantCode, name, currentData } = params;
    setProfilModal({
      accountId, tenantCode, name,
      form: {
        name:        currentData?.name        || name,
        description: currentData?.description || "",
        address:     currentData?.address     || "",
        city:        currentData?.city        || "",
        phone:       currentData?.phone       || "",
        email:       currentData?.email       || "",
        photo:       currentData?.photo       || "",
      },
      step: "ready"
    });
  }

  async function submitProfil() {
    if (!profilModal?.accountId) return;
    setProfilModal(prev => prev ? { ...prev, step: "saving" } : null);
    try {
      const r = await fetch(`${API}/api/pro-vitrine/${profilModal.accountId}/publish-info`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(profilModal.form)
      });
      const d = await r.json();
      if (d.success) {
        // Mettre à jour le nom dans la liste locale si propriétaire
        if (!userIsAdmin) {
          setAccounts(prev => prev.map(a => a.id === profilModal.accountId ? { ...a, name: profilModal.form.name } : a));
        }
        setProfilModal(null);
      } else {
        alert(trHors(d.message || "Erreur lors de la mise à jour du profil."));
        setProfilModal(prev => prev ? { ...prev, step: "ready" } : null);
      }
    } catch { alert(tr("Erreur de connexion.")); setProfilModal(prev => prev ? { ...prev, step: "ready" } : null); }
  }

  // ─── RENDU CHARGEMENT ────────────────────────────────────────────────────────

  if (loading || ouvertureDirecte) return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center", height:"100%", minHeight:300 }}>
      <div style={{ width:32, height:32, border:"3px solid #e2e8f0", borderTopColor:"#1a8f1a", borderRadius:"50%", animation:"spin 0.8s linear infinite" }} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  // ─── SOUS-COMPOSANTS LOCAUX ──────────────────────────────────────────────────

  const BandeauRegularisation = () => {
    if (accesGI?.mode !== "bloque") return null;
    return (
      <div style={{ background:"#fef2f2", border:"1px solid #fecaca", borderRadius:10, padding:"12px 16px", marginBottom:16 }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <span style={{ fontSize:20 }}>⛔</span>
            <div>
              <p style={{ margin:0, fontSize:13, color:"#991b1b", fontWeight:700 }}>
                {regul && !regul.moisDus ? tr("Compte suspendu par l'administrateur") : tr("Compte bloqué — abonnement non payé")}
              </p>
              <p style={{ margin:"2px 0 0", fontSize:11, color:"#b91c1c" }}>
                {regul && !regul.moisDus
                  ? tr("Rien à payer : contactez l'administrateur de Moftal.")
                  : regul
                  ? tr("{n} mois consommé(s) impayé(s) à régler : {montant} GNF", { n: regul.moisDus, montant: regul.montant.toLocaleString("fr-GN") })
                  : tr("Calcul du montant à régler...")}
              </p>
            </div>
          </div>
          <button onClick={() => setShowRegulPayment(true)} disabled={!regul?.moisDus}
            style={{ padding:"7px 14px", background:"#dc2626", color:"white", border:"none", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700, whiteSpace:"nowrap", opacity: regul?.moisDus ? 1 : 0.6 }}>
            {tr("Payer et débloquer")}
          </button>
        </div>
      </div>
    );
  };

  const BandeauAcces = () => {
    if (userIsAdmin || !accesGI?.aAcces) return null;
    if (accesGI.mode === "vie") return (
      <>
        <div style={{ background:"#f0fdf0", border:"1px solid #86efac", borderRadius:10, padding:"10px 16px", marginBottom:16, display:"flex", alignItems:"center", gap:10 }}>
          <span style={{ fontSize:20 }}>♾️</span>
          <p style={{ margin:0, fontSize:13, color:"#0f4b0f", fontWeight:700 }}>
            {tr("Gestion Interne à vie — Visibilité + Rendez-vous + Gestion complète, débloqués définitivement.")}
          </p>
        </div>
        <div style={{ background:"#fffbeb", border:"1px solid #fde68a", borderRadius:10, padding:"10px 16px", marginBottom:16, display:"flex", alignItems:"flex-start", gap:10 }}>
          <span style={{ fontSize:20 }}>ℹ️</span>
          <p style={{ margin:0, fontSize:12.5, color:"#92400e", lineHeight:1.5 }}>
            <strong>{tr("À venir :")}</strong>{" "}{tr("l'utilisation de l'outil de paiement Moftal deviendra obligatoire pour recevoir l'argent de vos clients via votre Gestion Interne. Ce n'est pas encore activé — vous serez informé avant tout changement.")}
          </p>
        </div>
      </>
    );
    if (accesGI.mode === "visibilite") return (
      <div style={{ background:"#eff6ff", border:"1px solid #93c5fd", borderRadius:10, padding:"12px 16px", marginBottom:16 }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <span style={{ fontSize:20 }}>🌐</span>
            <div>
              <p style={{ margin:0, fontSize:13, color:"#1e40af", fontWeight:700 }}>{tr("Formule Visibilité + Rendez-vous")}</p>
              <p style={{ margin:"2px 0 0", fontSize:11, color:"#3b82f6" }}>
                {tr("Page vitrine, publications et rendez-vous inclus. La gestion complète n'est pas incluse.")}
              </p>
            </div>
          </div>
          <button onClick={() => setShowPaywall(v => !v)} disabled={payGILoading}
            style={{ padding:"7px 14px", background:"#2563eb", color:"white", border:"none", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700, whiteSpace:"nowrap" }}>
            {payGILoading ? "..." : tr("Passer à la Gestion Interne")}
          </button>
        </div>
      </div>
    );
    if (accesGI.mode === "essai") return (
      <div style={{ background:"#eff6ff", border:"1px solid #93c5fd", borderRadius:10, padding:"12px 16px", marginBottom:16 }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, flexWrap:"wrap" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <span style={{ fontSize:20 }}>⏳</span>
            <div>
              <p style={{ margin:0, fontSize:13, color:"#1e40af", fontWeight:700 }}>
                {tr("Essai gratuit Gestion Interne —")}{" "}<strong>{tr(accesGI.joursRestants > 1 ? "{n} jours" : "{n} jour", { n: accesGI.joursRestants })}</strong>{" "}{tr("restant(s)")}
              </p>
              <p style={{ margin:"2px 0 0", fontSize:11, color:"#3b82f6" }}>
                {tr("Inclut : Visibilité + Rendez-vous + Gestion complète")}
              </p>
            </div>
          </div>
          <button onClick={() => setShowPaywall(v => !v)} disabled={payGILoading}
            style={{ padding:"7px 14px", background:"#2563eb", color:"white", border:"none", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700, whiteSpace:"nowrap" }}>
            {payGILoading ? "..." : tr("Voir les formules")}
          </button>
        </div>
      </div>
    );
    if (accesGI.mode === "paye") return (
      <div style={{ background:"#f0fdf0", border:"1px solid #86efac", borderRadius:10, padding:"10px 16px", marginBottom:16, display:"flex", alignItems:"center", gap:10 }}>
        <span style={{ fontSize:20 }}>✅</span>
        <div>
          <p style={{ margin:0, fontSize:13, color:"#0f4b0f", fontWeight:700 }}>
            {tr("Gestion Interne active —")}{" "}{tr(accesGI.joursRestants > 1 ? "{n} jours" : "{n} jour", { n: accesGI.joursRestants })}{" "}{tr("restant(s)")}
          </p>
          <p style={{ margin:"2px 0 0", fontSize:11, color:"#16a34a" }}>{tr("Visibilité + Rendez-vous + Gestion complète inclus")}</p>
        </div>
      </div>
    );
    return null;
  };

  const OffreVie = () => (
    <OffreGestionInterne accesGI={accesGI} disabled={payGILoading}
      onChoisir={payerGestionInterne} onVisibilite={() => navigate("/mes-comptes-pro")} />
  );

  const defaultTab: "pro" | "activite" = "activite";
  const tab = tabOverride ?? defaultTab;

  // La page des outils a son propre titre ; depuis l'Espace Pro, un bouton y ramène
  const TabButtons = () => tab === "activite" ? null : (
    <div style={{ marginBottom: 16 }}>
      <button onClick={() => setTabOverride("activite")}
        style={{ width:"100%", padding:"12px 0", borderRadius:10, border:"2px solid transparent", cursor:"pointer", fontSize:14, fontWeight:800, background:"#f1f5f9", color:"#475569" }}>
        🛠️ {tr("Outils de travail")}
      </button>
    </div>
  );

  // ─── VUE ADMIN ───────────────────────────────────────────────────────────────

  if (userIsAdmin) {
    const realTenants = adminTenants.filter((t) => !t.tenant_code?.startsWith("DEMO-REF-"));
    const tenantsByType: Record<string, TenantGestion[]> = {};
    realTenants.forEach((t) => {
      if (!tenantsByType[t.type]) tenantsByType[t.type] = [];
      tenantsByType[t.type].push(t);
    });
    const totalReal = realTenants.length;

    // Madrasa = École : la carte ne reste que s'il existe d'anciennes madrasas
    const GESTION_SERVICES = [
      { type: "clinic",          label: "Clinique / Hôpital",         emoji: "🏥", img: "/gestion/clinique.png", gradient: "linear-gradient(135deg,#1a8f1a,#1a8f1a)",   border: "#bbf7bb", bgLight: "#f0fdfa", textColor: "#0f4b0f", features: "Patients · Personnel médical · RDV · Ordonnances · Dossiers · Paiements", demoCode: "DEMO-REF-CLIN",  path: "gestion-clinique",     btn: "#1a8f1a", btnH: "#156315" },
      { type: "school",          label: "École / Université",          emoji: "🎓", img: "/gestion/ecole.png", gradient: "linear-gradient(135deg,#f59e0b,#f97316)",   border: "#fde68a", bgLight: "#fffbeb", textColor: "#92400e", features: "Élèves · Personnel · Classes · Présences · Notes · Frais scolaires",   demoCode: "DEMO-REF-ECO",   path: "gestion-ecole",        btn: "#f59e0b", btnH: "#d97706" },
      { type: "mosque",          label: "Réseau Imam",                 emoji: "🕌", gradient: "linear-gradient(135deg,#156315,#1a8f1a)",   border: "#bbf7bb", bgLight: "#f0fdf0", textColor: "#14532d", features: "Imams · Fidèles · Prédications · Mosquées partenaires · Dons · Coran", demoCode: "DEMO-REF-MSQ",   path: "gestion-mosquee",      btn: "#156315", btnH: "#0f4b0f" },
      { type: "reseau",          label: "Réseau",                      emoji: "🌐", gradient: "linear-gradient(135deg,#1d4ed8,#2563eb)",   border: "#bfdbfe", bgLight: "#eff6ff", textColor: "#1e3a8a", features: "Membres · Projets · Cotisations · Annonces · Événements",           demoCode: "DEMO-REF-RESEAU",path: "gestion-reseau",        btn: "#2563eb", btnH: "#1d4ed8" },
      { type: "madrasa",         label: "Madrasa / Daroul",            emoji: "📖", gradient: "linear-gradient(135deg,#0891b2,#2563eb)",   border: "#a5f3fc", bgLight: "#ecfeff", textColor: "#164e63", features: "Élèves · Enseignants · Cours religieux · Présences · Certificats",  demoCode: "DEMO-REF-MDS",   path: "gestion-madrasa",      btn: "#0891b2", btnH: "#0e7490" },
      { type: "commerce",        label: "Boutique / Commerce",         emoji: "🏪", img: "/gestion/commerce.png", gradient: "linear-gradient(135deg,#ea580c,#eab308)",   border: "#fed7aa", bgLight: "#fff7ed", textColor: "#7c2d12", features: "Stock · Ventes · Clients · Caisse · Crédits · Fournisseurs",         demoCode: "DEMO-REF-COM",   path: "gestion-commerce",     btn: "#ea580c", btnH: "#c2410c" },
      { type: "enterprise",      label: "Entreprise",                  emoji: "🏢", gradient: "linear-gradient(135deg,#4338ca,#7c3aed)",   border: "#c7d2fe", bgLight: "#eef2ff", textColor: "#312e81", features: "Employés · Clients · Contrats / Projets · Annonces",              demoCode: "DEMO-REF-ENT",   path: "gestion-entreprise",   btn: "#4f46e5", btnH: "#4338ca" },
      { type: "ngo",             label: "ONG & Associations",          emoji: "🤝", gradient: "linear-gradient(135deg,#be123c,#e11d48)",   border: "#fecdd3", bgLight: "#fff1f2", textColor: "#9f1239", features: "Bénévoles · Projets · Collectes de dons · Annonces",             demoCode: "DEMO-REF-NGO",   path: "gestion-ngo",          btn: "#e11d48", btnH: "#be123c" },
      { type: "journalist",      label: "Journalistes / Médias",       emoji: "📰", gradient: "linear-gradient(135deg,#b91c1c,#dc2626)",   border: "#fecaca", bgLight: "#fff1f2", textColor: "#991b1b", features: "Journalistes · Articles · Abonnés · Annonces",                  demoCode: "DEMO-REF-JOUR",  path: "gestion-journaliste",  btn: "#dc2626", btnH: "#b91c1c" },
      { type: "scientist",       label: "Scientifiques",               emoji: "🔬", gradient: "linear-gradient(135deg,#3730a3,#4338ca)",   border: "#c7d2fe", bgLight: "#eef2ff", textColor: "#312e81", features: "Chercheurs · Publications · Projets scientifiques · Annonces",   demoCode: "DEMO-REF-SCIEN", path: "gestion-scientifique", btn: "#4338ca", btnH: "#3730a3" },
      { type: "supplier",        label: "Fournisseurs / Grossistes",   emoji: "🚚", gradient: "linear-gradient(135deg,#0e7490,#0891b2)",   border: "#a5f3fc", bgLight: "#ecfeff", textColor: "#164e63", features: "Produits · Clients / Revendeurs · Commandes · Annonces",          demoCode: "DEMO-REF-FOUR",  path: "gestion-fournisseur",  btn: "#0e7490", btnH: "#0c6072" },
      { type: "security_agency", label: "Agences de Sécurité",         emoji: "🛡️", gradient: "linear-gradient(135deg,#334155,#475569)",   border: "#cbd5e1", bgLight: "#f8fafc", textColor: "#1e293b", features: "Agents · Missions · Clients · Annonces de sécurité",            demoCode: "DEMO-REF-SECU",  path: "gestion-securite",     btn: "#475569", btnH: "#334155" },
      { type: "immobilier",      label: "Immobilier",                  emoji: "🏠", gradient: "linear-gradient(135deg,#92400e,#b45309)",   border: "#fde68a", bgLight: "#fffbeb", textColor: "#78350f", features: "Biens · Locataires · Loyers · Maintenance · Annonces",           demoCode: "DEMO-REF-IMMO",  path: "gestion-immobilier",   btn: "#b45309", btnH: "#92400e" },
      { type: "restaurant",      label: "Restaurant",                  emoji: "🍽️", gradient: "linear-gradient(135deg,#9a3412,#ea580c)",   border: "#fed7aa", bgLight: "#fff7ed", textColor: "#7c2d12", features: "Menu · Tables · Commandes · Équipe · CA du jour",               demoCode: "DEMO-REF-RESTO", path: "gestion-restaurant",   btn: "#ea580c", btnH: "#c2410c" },
      { type: "transport",       label: "Transport & Livraison",       emoji: "🚌", gradient: "linear-gradient(135deg,#1e40af,#1d4ed8)",   border: "#bfdbfe", bgLight: "#eff6ff", textColor: "#1e3a8a", features: "Véhicules · Chauffeurs · Trajets · Réservations · Annonces",      demoCode: "DEMO-REF-TRANS", path: "gestion-transport",    btn: "#1d4ed8", btnH: "#1e40af" },
      { type: "mairie",          label: "Mairie / État Civil",         emoji: "🏛️", gradient: "linear-gradient(135deg,#1e3a8a,#1d4ed8)",   border: "#bfdbfe", bgLight: "#eff6ff", textColor: "#1e3a8a", features: "Mariages · Naissances · Décès · Certificats · Agents",           demoCode: "DEMO-REF-MAIR",  path: "gestion-mairie",       btn: "#1d4ed8", btnH: "#1e3a8a" },
      { type: "vendor",          label: "Vendeur / Détaillant",        emoji: "🛒", img: "/gestion/vendeur.png", gradient: "linear-gradient(135deg,#0e7490,#0891b2)",   border: "#a5f3fc", bgLight: "#ecfeff", textColor: "#164e63", features: "Produits · Ventes journalières · Clients · Dépenses",            demoCode: "DEMO-REF-VENT",  path: "gestion-vendeur",      btn: "#0891b2", btnH: "#0e7490" },
      { type: "producer",        label: "Entreprise de Production",    emoji: "🏭", gradient: "linear-gradient(135deg,#5b21b6,#7c3aed)",   border: "#ddd6fe", bgLight: "#f5f3ff", textColor: "#3b0764", features: "Produits fabriqués · Lots · Commandes · Personnel",              demoCode: "DEMO-REF-PROD",  path: "gestion-producer",     btn: "#7c3aed", btnH: "#6d28d9" },
      { type: "beauty",          label: "Beauté & Bien-être",          emoji: "💈", gradient: "linear-gradient(135deg,#be185d,#db2777)",   border: "#fbcfe8", bgLight: "#fdf2f8", textColor: "#831843", features: "Services · Rendez-vous · Personnel · Clients · Caisse du jour",  demoCode: "DEMO-REF-BEAU",  path: "gestion-beauty",       btn: "#db2777", btnH: "#be185d" },
      { type: "artisan",         label: "Artisanat & Services",        emoji: "🔧", gradient: "linear-gradient(135deg,#92400e,#d97706)",   border: "#fde68a", bgLight: "#fffbeb", textColor: "#78350f", features: "Interventions · Services · Devis · Clients · Annonces",          demoCode: "DEMO-REF-ARTI",  path: "gestion-artisan",      btn: "#d97706", btnH: "#b45309" },
      { type: "lawyer",          label: "Juridique (Avocats, Conseil)", emoji: "⚖️", gradient: "linear-gradient(135deg,#7f1d1d,#b45309)",   border: "#fecaca", bgLight: "#fef2f2", textColor: "#7f1d1d", features: "Rendez-vous · Dossiers · Clients · Équipe · Prestations",        demoCode: "DEMO-REF-JURI",  path: "gestion-juridique",    btn: "#7f1d1d", btnH: "#991b1b" },
    ].filter(s => s.type !== "madrasa" || tenantsByType.madrasa);

    return (
      <>
        <div style={{ maxWidth:1000, margin:"0 auto", padding:"6px 20px" }}>
          <style>{`@keyframes fadeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}`}</style>

          <TabButtons />

          {tab === "pro" && <>
            {/* L'admin voit toutes les commandes de l'Échange, sans limite */}
            <CommandesRecues tout toujoursVisible />
            {/* Header Super Admin */}
            <div style={{ background:"linear-gradient(135deg,#1d4ed8,#4f46e5)", borderRadius:16, padding:"22px 28px", marginBottom:36, display:"flex", flexWrap:"wrap", alignItems:"center", gap:16 }}>
              <div style={{ fontSize:40 }}>👑</div>
              <div style={{ flex:"1 1 180px" }}>
                <div style={{ fontWeight:800, color:"white", fontSize:18 }}>{tr("Espace Administrateur")}</div>
                <div style={{ fontSize:13, color:"rgba(255,255,255,0.8)", marginTop:4 }}>
                  {GESTION_SERVICES.length}{" "}{tr("services ·")}{" "}{tr(totalReal !== 1 ? "{n} établissements" : "{n} établissement", { n: totalReal })}{" "}{tr("enregistré(s)")}
                </div>
              </div>
              <div style={{ background:"rgba(255,255,255,0.15)", borderRadius:12, padding:"10px 18px", textAlign:"center" }}>
                <div style={{ fontSize:24, fontWeight:800, color:"white" }}>{totalReal}</div>
                <div style={{ fontSize:11, color:"rgba(255,255,255,0.8)" }}>{tr("actifs")}</div>
              </div>
              <button onClick={() => navigate(-1)} style={{ background:"rgba(255,255,255,0.2)", color:"white", border:"1px solid rgba(255,255,255,0.3)", borderRadius:10, padding:"9px 16px", cursor:"pointer", fontSize:13, fontWeight:600, whiteSpace:"nowrap" }}>{tr("← Retour")}</button>
            </div>

            {/* Actions rapides admin */}
            <div style={{ display:"flex", gap:12, flexWrap:"wrap", marginBottom:28 }}>
              <button onClick={() => navigate("/admin/retraits")}
                style={{ display:"flex", alignItems:"center", gap:10, padding:"13px 20px", background:"white", border:"2px solid #059669", borderRadius:14, cursor:"pointer", fontWeight:700, color:"#059669", fontSize:14, boxShadow:"0 2px 8px rgba(5,150,105,0.12)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "#ecfdf5"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = "white"; }}>
                <span style={{ fontSize:22 }}>💳</span>
                <div style={{ textAlign:"left" }}>
                  <div>{tr("Retraits cliniques")}</div>
                  <div style={{ fontSize:11, color:"#64748b", fontWeight:500 }}>{tr("Approuver / refuser les demandes")}</div>
                </div>
              </button>
              <button onClick={() => navigate("/admin")}
                style={{ display:"flex", alignItems:"center", gap:10, padding:"13px 20px", background:"white", border:"2px solid #6366f1", borderRadius:14, cursor:"pointer", fontWeight:700, color:"#6366f1", fontSize:14, boxShadow:"0 2px 8px rgba(99,102,241,0.12)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "#eef2ff"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = "white"; }}>
                <span style={{ fontSize:22 }}>🛡️</span>
                <div style={{ textAlign:"left" }}>
                  <div>{tr("Tableau de bord")}</div>
                  <div style={{ fontSize:11, color:"#64748b", fontWeight:500 }}>{tr("Modération et paramètres")}</div>
                </div>
              </button>
            </div>

            {/* Section 1 : Espaces de référence */}
            <div style={{ marginBottom:40 }}>
              <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:6 }}>
                <div style={{ width:4, height:24, background:"#1a8f1a", borderRadius:2 }} />
                <h2 style={{ margin:0, fontSize:18, fontWeight:800, color:"#0f172a" }}>{tr("Professionnel —")}{" "}{GESTION_SERVICES.length}{" "}{tr("espaces de référence")}</h2>
              </div>
              <p style={{ margin:"0 0 20px 14px", fontSize:13, color:"#64748b" }}>
                {tr("Chaque espace vous appartient exclusivement. Identique à ce que voit un établissement client après abonnement.")}
              </p>

              <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(290px,1fr))", gap:18 }}>
                {GESTION_SERVICES.map((svc, i) => {
                  const realList = tenantsByType[svc.type] || [];
                  const vitrinePath = ADMIN_SERVICES.find(a => a.type === svc.type)?.vitrinePath || "";
                  return (
                    <div key={svc.type} style={{ borderRadius:16, overflow:"hidden", boxShadow:"0 3px 14px rgba(0,0,0,0.09)", border:`1px solid ${svc.border}`, animation:`fadeIn 0.2s ease ${i * 0.07}s both` }}>
                      {/* Illustration (secteurs prioritaires) */}
                      {svc.img && (
                        <img src={svc.img} alt={svc.label} style={{ width:"100%", height:110, objectFit:"cover", display:"block" }} />
                      )}
                      {/* Header gradient */}
                      <div style={{ background:svc.gradient, padding:"18px 20px", display:"flex", alignItems:"center", gap:14 }}>
                        <span style={{ fontSize:38 }}>{svc.emoji}</span>
                        <div style={{ color:"white" }}>
                          <div style={{ fontWeight:800, fontSize:15 }}>{tr(svc.label)}{" "}{tr("Référence Admin")}</div>
                          <div style={{ fontSize:11, opacity:0.8, marginTop:3 }}>{tr("Code :")}{" "}{svc.demoCode}{" "}{tr("· Espace de référence")}</div>
                        </div>
                      </div>
                      {/* Features */}
                      <div style={{ background:svc.bgLight, padding:"10px 20px", fontSize:12, color:svc.textColor, borderBottom:`1px solid ${svc.border}`, fontWeight:500 }}>
                        {tr(svc.features)}
                      </div>
                      {/* Body */}
                      <div style={{ background:"white", padding:"16px 20px" }}>
                        {realList.length > 0 && (
                          <div style={{ fontSize:12, color:"#64748b", marginBottom:12 }}>
                            <strong style={{ color:svc.btn }}>{realList.length}</strong>{" "}{tr("établissement")}{tr(realList.length > 1 ? "{n} inscrits" : "{n} inscrit", { n: realList.length > 1 ? "s" : "" })}
                          </div>
                        )}
                        <div style={{ display:"flex", gap:8 }}>
                          <button onClick={() => navigate(`/${svc.path}/${svc.demoCode}`)}
                            style={{ flex:1, padding:"11px 0", background:svc.btn, color:"white", border:"none", borderRadius:10, cursor:"pointer", fontWeight:700, fontSize:13 }}
                            onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = svc.btnH; }}
                            onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = svc.btn; }}>
                            {tr("Ouvrir →")}
                          </button>
                          {vitrinePath && (
                            <button onClick={() => navigate(`/${vitrinePath}/${svc.demoCode}`)}
                              style={{ padding:"11px 14px", background:"white", color:svc.btn, border:`1.5px solid ${svc.btn}`, borderRadius:10, cursor:"pointer", fontWeight:700, fontSize:13 }}
                              title={tr("Voir le site public vitrine")}>
                              🌐
                            </button>
                          )}
                        </div>
                        {/* Établissements réels avec actions rapides */}
                        {realList.length > 0 && (
                          <div style={{ marginTop:12, display:"flex", flexDirection:"column", gap:5 }}>
                            <div style={{ fontSize:11, fontWeight:700, color:"#94a3b8", textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:2 }}>{tr("Établissements réels")}</div>
                            {realList.slice(0, 3).map((t) => (
                              <div key={t.tenant_code} style={{ background:svc.bgLight, border:`1px solid ${svc.border}`, borderRadius:8, overflow:"hidden" }}>
                                <button onClick={() => navigate(`/${svc.path}/${t.tenant_code}`)}
                                  style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"8px 12px", background:"transparent", border:"none", cursor:"pointer", fontSize:12, width:"100%", textAlign:"left" }}>
                                  <span style={{ fontWeight:600, color:"#0f172a", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{t.name}</span>
                                  <span style={{ color:svc.btn, fontWeight:700, flexShrink:0, marginLeft:8 }}>{tr("Ouvrir ›")}</span>
                                </button>
                                {t.professional_account_id && (
                                  <div style={{ borderTop:`1px solid ${svc.border}`, padding:"6px 12px", display:"flex", gap:6 }}>
                                    <button onClick={() => openPublishModal({ accountId: t.professional_account_id, tenantCode: t.tenant_code, name: t.name })}
                                      style={{ flex:1, padding:"5px 0", background:svc.btn, color:"white", border:"none", borderRadius:7, cursor:"pointer", fontSize:11, fontWeight:700 }}>
                                      {tr("Publier")}
                                    </button>
                                    <button onClick={() => openProfilModal({ accountId: t.professional_account_id, tenantCode: t.tenant_code, name: t.name, currentData: t })}
                                      style={{ flex:1, padding:"5px 0", background:"white", color:svc.btn, border:`1px solid ${svc.btn}`, borderRadius:7, cursor:"pointer", fontSize:11, fontWeight:700 }}>
                                      {tr("Profil")}
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                            {realList.length > 3 && <div style={{ fontSize:11, color:"#94a3b8", textAlign:"center" }}>+{tr(realList.length - 3 > 1 ? "{n} autres" : "{n} autre", { n: realList.length - 3 })}</div>}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Section 2 : Tous les établissements réels */}
            {totalReal > 0 && (
              <>
                <div style={{ borderTop:"2px solid #f1f5f9", paddingTop:28, marginBottom:16 }}>
                  <h2 style={{ margin:0, fontSize:17, fontWeight:800, color:"#0f172a" }}>{tr("Tous les établissements (")}{totalReal})</h2>
                  <p style={{ margin:"4px 0 0", fontSize:13, color:"#64748b" }}>{tr("Publier, modifier le profil ou accéder à la gestion de chaque établissement")}</p>
                </div>
                <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                  {realTenants.map((t, i) => {
                    const info = getTypeInfo(t.type);
                    return (
                      <div key={t.tenant_code} style={{ background:"white", border:"1px solid #e2e8f0", borderRadius:12, overflow:"hidden", animation:`fadeIn 0.15s ease ${i * 0.03}s both`, boxShadow:"0 1px 3px rgba(0,0,0,0.04)" }}>
                        {/* Ligne principale */}
                        <button onClick={() => navigate(`/${info.path}/${t.tenant_code}`)}
                          style={{ display:"flex", flexWrap:"wrap", alignItems:"center", gap:"10px 14px", width:"100%", textAlign:"left", padding:"13px 16px", cursor:"pointer", background:"transparent", border:"none" }}
                          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "#f8fafc"; }}
                          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}>
                          <LogoCompte tenantCode={t.tenant_code} logoUrl={t.logo_url || t.photo} name={t.name} type={t.type} size={38} radius={8} />
                          <div style={{ flex:"1 1 170px", minWidth:0 }}>
                            <div style={{ fontWeight:700, color:"#0f172a", fontSize:14, overflowWrap:"anywhere" }}>{t.name}</div>
                            <div style={{ display:"flex", gap:6, marginTop:2, flexWrap:"wrap" }}>
                              <span style={{ padding:"1px 8px", background:info.bg, color:info.color, borderRadius:20, fontSize:11, fontWeight:600 }}>{tr(info.label)}</span>
                              {t.tenant_code && <span style={{ fontFamily:"monospace", fontSize:11, color:"#94a3b8", overflowWrap:"anywhere" }}>{t.tenant_code}</span>}
                              {t.owner_numero_h && <span style={{ fontFamily:"monospace", fontSize:10, background:"#f1f5f9", color:"#64748b", padding:"1px 6px", borderRadius:4 }}>{t.owner_numero_h}</span>}
                            </div>
                          </div>
                          <div style={{ display:"flex", gap:8, alignItems:"center", flexShrink:0, marginLeft:"auto" }}>
                            {info.vitrinePath && (
                              <span onClick={e => { e.stopPropagation(); navigate(`/${info.vitrinePath}/${t.tenant_code}`); }}
                                style={{ padding:"4px 10px", background:"#f0fdf0", color:"#1a8f1a", borderRadius:6, fontSize:11, fontWeight:700, cursor:"pointer", border:"1px solid #bbf7bb" }}>
                                {tr("Vitrine")}
                              </span>
                            )}
                            <div style={{ color:info.color, fontSize:13, fontWeight:700 }}>{tr("Ouvrir ›")}</div>
                          </div>
                        </button>

                        {/* Pied de carte : actions admin */}
                        <div style={{ borderTop:"1px solid #f1f5f9", padding:"8px 16px", background:"#fafbfc", display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
                          {t.professional_account_id ? (
                            <>
                              <button onClick={() => openPublishModal({ accountId: t.professional_account_id, tenantCode: t.tenant_code, name: t.name })}
                                style={{ padding:"6px 14px", background:"#2563eb", color:"white", border:"none", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700, display:"flex", alignItems:"center", gap:6 }}>
                                {tr("Nouvelle publication")}
                              </button>
                              <button onClick={() => openProfilModal({ accountId: t.professional_account_id, tenantCode: t.tenant_code, name: t.name, currentData: t })}
                                style={{ padding:"6px 14px", background:"#f0fdf4", color:"#059669", border:"1.5px solid #a7f3d0", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700, display:"flex", alignItems:"center", gap:6 }}>
                                {tr("Modifier le profil")}
                              </button>
                            </>
                          ) : (
                            <span style={{ fontSize:12, color:"#94a3b8" }}>{tr("Aucun compte professionnel lié")}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </>}
        </div>

        {tab === "activite" && <Activite embedded />}

        {/* Modals */}
        {publishModal && (
          <PublierModal
            modal={publishModal}
            token={token}
            onChange={form => setPublishModal(prev => prev ? { ...prev, form } : null)}
            onSubmit={submitPublication}
            onDelete={deletePublication}
            onClose={() => setPublishModal(null)}
          />
        )}
        {profilModal && (
          <ProfilModalComp
            modal={profilModal}
            onChange={form => setProfilModal(prev => prev ? { ...prev, form } : null)}
            onSubmit={submitProfil}
            onClose={() => setProfilModal(null)}
          />
        )}
      </>
    );
  }

  // ─── VUE PROPRIÉTAIRE ────────────────────────────────────────────────────────

  const filtered = accounts.filter(a =>
    !search || a.name?.toLowerCase().includes(search.toLowerCase()) || a.tenant_code?.toLowerCase().includes(search.toLowerCase())
  );

  const sansAcces = accounts.length > 0 && accesGI && !accesGI.aAcces;

  let espacePro: { emoji: string; titre: string; desc: string; label: string; onClick: () => void };
  if (erreurComptes) {
    espacePro = {
      emoji: "⚠️", titre: "Espace Pro",
      desc: "Impossible de charger vos comptes. Vérifiez votre connexion et réessayez.",
      label: "Réessayer",
      onClick: () => { chargerComptes(); },
    };
  } else if (accounts.length === 0) {
    espacePro = {
      emoji: "💼", titre: "Espace Pro",
      desc: "Inscrivez-vous comme professionnel pour ouvrir votre espace de gestion.",
      label: "Créer un compte pro",
      onClick: () => navigate("/inscription-pro"),
    };
  } else if (accesGI?.mode === "bloque") {
    espacePro = {
      emoji: "⛔", titre: "Espace Pro",
      desc: "Compte bloqué pour impayé — réglez vos mois consommés pour continuer.",
      label: "Payer et débloquer",
      onClick: () => setShowRegulPayment(true),
    };
  } else if (accesGI?.mode === "visibilite") {
    // Formule Visibilité : l'Espace Pro (vitrine, publications, rendez-vous), pas la gestion complète
    espacePro = {
      emoji: "🌐", titre: "Espace Pro",
      desc: accounts.length === 1 ? (accounts[0].name || "") : tr("{n} établissements", { n: accounts.length }),
      label: "Ouvrir mon Espace Pro",
      onClick: () => navigate(`/espace-pro/${accounts[0].id}`),
    };
  } else if (sansAcces) {
    espacePro = {
      emoji: "🔒", titre: "Espace Pro",
      desc: "Votre abonnement est terminé. Votre compte reste visible : réglez pour retrouver vos demandes et vos données.",
      label: "Débloquer mon Espace Pro",
      onClick: () => setShowPaywall(v => !v),
    };
  } else if (accounts.length === 1) {
    espacePro = {
      emoji: "📊", titre: "Espace Pro",
      desc: accounts[0].name || "",
      label: "Ouvrir la gestion complète",
      onClick: () => ouvrirGestion(accounts[0]),
    };
  } else {
    espacePro = {
      emoji: "📊", titre: "Espace Pro",
      desc: tr("{n} établissements", { n: accounts.length }),
      label: "Mes espaces pro",
      onClick: () => document.getElementById("mes-espaces-pro-liste")?.scrollIntoView({ behavior: "smooth" }),
    };
  }

  return (
    <div>
      <div style={{ maxWidth:1000, margin:"0 auto", padding:"4px 20px 0" }}>
        <style>{`@keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}`}</style>

        <div style={{ borderTop:"1.5px solid #e2e8f0", marginBottom: tab === "activite" ? 6 : 16 }} />

        <MesLieuxDeTravail />
        <TabButtons />

        {tab === "pro" && <>
          {/* Commandes reçues sur l'Échange */}
          <CommandesRecues />
          {/* Bandeau Espace Pro */}
          <div style={{ background:"linear-gradient(135deg,#1a8f1a,#156315)", borderRadius:14, padding:"18px 22px", marginBottom:12, display:"flex", alignItems:"center", gap:16, flexWrap:"wrap", justifyContent:"space-between" }}>
            <div style={{ display:"flex", alignItems:"center", gap:14 }}>
              <div style={{ fontSize:32 }}>{espacePro.emoji}</div>
              <div>
                <div style={{ color:"white", fontWeight:800, fontSize:16 }}>{espacePro.titre}</div>
                <div style={{ color:"rgba(255,255,255,0.85)", fontSize:13, marginTop:2 }}>{tr(espacePro.desc)}</div>
              </div>
            </div>
            <button onClick={espacePro.onClick}
              style={{ padding:"10px 18px", background:"white", color:"#156315", border:"none", borderRadius:10, cursor:"pointer", fontSize:13, fontWeight:800, whiteSpace:"nowrap" }}>
              {tr(espacePro.label)}
            </button>
          </div>

          <BandeauRegularisation />
          {showPaywall && sansAcces && accesGI?.mode !== "bloque" && <OffreVie />}
          <BandeauAcces />

          {/* Liste des comptes — toujours visible dès qu'il y en a */}
          {accounts.length > 0 && (
            <div id="mes-espaces-pro-liste" style={{ marginBottom:16 }}>
              {accounts.length > 1 && (
                <h2 style={{ margin:"0 0 10px", fontSize:15, fontWeight:800, color:"#0f172a" }}>{tr("Mes espaces de gestion")}</h2>
              )}

              {accounts.length > 4 && (
                <div style={{ position:"relative", marginBottom:12 }}>
                  <svg style={{ position:"absolute", left:12, top:"50%", transform:"translateY(-50%)" }} width="14" height="14" fill="none" stroke="#94a3b8" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                  <input value={search} onChange={e => setSearch(e.target.value)} placeholder={tr("Rechercher...")}
                    style={{ width:"100%", border:"1px solid #e2e8f0", borderRadius:8, padding:"9px 12px 9px 34px", fontSize:13, outline:"none", boxSizing:"border-box" }} />
                </div>
              )}

              <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                {filtered.map((a, i) => {
                  const info = getTypeInfo(a.type);
                  // Bloqué = rien ne fonctionne. Sinon, accès complet si essai/abonnement valide.
                  const estBloque = a.subscriptionStatus === 'blocked';
                  const peutGerer = !estBloque && (!accesGI || accesGI.aAcces);
                  return (
                    <div key={a.tenant_code || a.id} style={{ background:"white", border:"1px solid #e2e8f0", borderRadius:12, overflow:"hidden", animation:`fadeIn 0.2s ease ${i * 0.05}s both`, boxShadow:"0 1px 3px rgba(0,0,0,0.05)" }}>
                      {/* Ligne principale */}
                      <button onClick={() => ouvrirGestion(a)}
                        style={{ display:"flex", alignItems:"center", gap:16, width:"100%", textAlign:"left", padding:"16px 20px", cursor:"pointer", background:"transparent", border:"none", transition:"background 0.15s" }}
                        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "#f8fafc"; }}
                        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}>
                        <LogoCompte tenantCode={a.tenant_code} logoUrl={a.photo} name={a.name} type={a.type} size={44} radius={10} />
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ fontWeight:700, color:"#0f172a", fontSize:15, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{a.name}</div>
                          <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:3, flexWrap:"wrap" }}>
                            <span style={{ padding:"1px 8px", background:info.bg, color:info.color, borderRadius:20, fontSize:11, fontWeight:600 }}>{tr(info.label)}</span>
                            {a.subscriptionStatus === 'blocked' && (
                              <span style={{ padding:"1px 8px", background:"#fef2f2", color:"#dc2626", borderRadius:20, fontSize:11, fontWeight:700 }}>{tr("Compte bloqué")}</span>
                            )}
                            {a.subscriptionStatus === 'overdue' && (
                              <span style={{ padding:"1px 8px", background:"#fffbeb", color:"#b45309", borderRadius:20, fontSize:11, fontWeight:600 }}>{tr("Abonnement expiré")}</span>
                            )}
                            {a.subscriptionStatus === 'never_paid' && !accesGI?.aAcces && (
                              <span style={{ padding:"1px 8px", background:"#fffbeb", color:"#b45309", borderRadius:20, fontSize:11, fontWeight:600 }}>{tr("Essai terminé")}</span>
                            )}
                          </div>
                        </div>
                        <div style={{ color:info.color, fontSize:13, fontWeight:600, flexShrink:0 }}>{tr("Gérer ›")}</div>
                      </button>

                      {/* Pied de carte : toutes les actions */}
                      <div style={{ borderTop:"1px solid #f1f5f9", padding:"8px 20px", background:"#fafbfc" }}>
                        <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
                          {/* Site vitrine et connexion de clients : seulement si CE compte a la Gestion Interne (formule 2) */}
                          {info.vitrinePath && a.tenant_code && compteAvecGestion(a) && (
                            <button onClick={() => navigate(`/${info.vitrinePath}/${a.tenant_code}`)}
                              style={{ padding:"6px 14px", background:info.color, color:"white", border:"none", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700 }}>
                              {tr("Voir le site client")}
                            </button>
                          )}
                          {peutGerer && a.id && (
                            <>
                              <button onClick={() => openPublishModal({ accountId: a.id, tenantCode: a.tenant_code, name: a.name })}
                                style={{ padding:"6px 14px", background:"#2563eb", color:"white", border:"none", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700 }}>
                                {tr("Nouvelle publication")}
                              </button>
                              <button onClick={() => openProfilModal({ accountId: a.id, tenantCode: a.tenant_code, name: a.name, currentData: a })}
                                style={{ padding:"6px 14px", background:"#f0fdf4", color:"#059669", border:"1.5px solid #a7f3d0", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700 }}>
                                {tr("Modifier le profil")}
                              </button>
                            </>
                          )}
                          {compteAvecGestion(a) && <button onClick={() => setConnectModal({ accountId: a.id, name: a.name })}
                            style={{ padding:"6px 14px", background:"#f8fafc", color:"#475569", border:"1.5px solid #e2e8f0", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700, marginLeft:"auto" }}>
                            {tr("Connecter un client")}
                          </button>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>}
      </div>

      {tab === "activite" && <Activite embedded />}

      {/* Modal connecter client */}
      {connectModal && (
        <AddPersonModal
          title={`${tr("Connecter un client")} — ${connectModal.name}`}
          onSelect={async (numeroH) => {
            try {
              const r = await fetch(`${API}/api/professionals/${connectModal.accountId}/connect-client`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                body: JSON.stringify({ clientNumeroH: numeroH })
              });
              const d = await r.json();
              alert(trHors(d.message || (d.success ? "Client connecté avec succès !" : "Erreur lors de la connexion.")));
            } catch { alert(tr("Erreur de connexion au serveur.")); }
            setConnectModal(null);
          }}
          onClose={() => setConnectModal(null)}
          myNumeroH={currentUser?.numeroH}
          myPrenom={currentUser?.prenom}
          myNom={currentUser?.nomFamille}
        />
      )}

      {/* Modals publication et profil */}
      {publishModal && (
        <PublierModal
          modal={publishModal}
          token={token}
          onChange={form => setPublishModal(prev => prev ? { ...prev, form } : null)}
          onSubmit={submitPublication}
          onDelete={deletePublication}
          onClose={() => setPublishModal(null)}
        />
      )}
      {profilModal && (
        <ProfilModalComp
          modal={profilModal}
          onChange={form => setProfilModal(prev => prev ? { ...prev, form } : null)}
          onSubmit={submitProfil}
          onClose={() => setProfilModal(null)}
        />
      )}
      {showGIPayment && (
        <PaymentModal
          isOpen={showGIPayment}
          onClose={() => setShowGIPayment(false)}
          onSuccess={() => {
            setShowGIPayment(false);
            fetch(`${API}/api/payment/acces-gestion-interne`, { headers: { Authorization: `Bearer ${token}` } })
              .then(r => r.json()).then(d => { if (d.success) setAccesGI(d); }).catch(() => {});
          }}
          amount={prixMapGI()[periodeGI] || 0}
          currency="GNF"
          purpose={purposeMapGI[periodeGI]}
          relatedId={accesGI?.proId}
          description={`Gestion Interne ${periodeGI === "mois" ? "mensuel" : periodeGI === "troisMois" ? "3 mois" : periodeGI === "an" ? "annuel" : "à vie"}`}
        />
      )}
      {showRegulPayment && regul && (
        <PaymentModal
          isOpen={showRegulPayment}
          onClose={() => setShowRegulPayment(false)}
          onSuccess={() => {
            setShowRegulPayment(false);
            setRegul(null);
            fetch(`${API}/api/payment/acces-gestion-interne`, { headers: { Authorization: `Bearer ${token}` } })
              .then(r => r.json()).then(d => { if (d.success) setAccesGI(d); }).catch(() => {});
          }}
          amount={regul.montant}
          currency="GNF"
          purpose="regularisation"
          relatedId={accesGI?.proId}
          description={`Régularisation — ${regul.moisDus} mois impayé${regul.moisDus > 1 ? "s" : ""}`}
        />
      )}
    </div>
  );
}
