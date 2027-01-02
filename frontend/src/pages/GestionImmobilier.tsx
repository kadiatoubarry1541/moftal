import { trHors, localeDate } from "../i18n/traduction";
import { useState, useEffect } from "react";
import { useTraduction } from "../i18n/traduction";
import AccesRefuseGestion from "../components/AccesRefuseGestion";
import { useParams, useNavigate } from "react-router-dom";
import { getSessionUser, getPhotoUrl } from "../utils/auth";
import DynamicAppManifest from "../components/DynamicAppManifest";
import { TenantLogo, MoftalMark, TenantCodeCard } from "../components/GestionBrand";
import ActionsFiche from "../components/ActionsFiche";
import { envoyerGestion } from "../utils/envoyerGestion";
import { libelle } from "../utils/libelles";
import { goToMoftal } from "../utils/goToMoftal";
import ParametreLangue from "../components/ParametreLangue";
import ParametresEspacePro from "../components/ParametresEspacePro";
import RenseignementsEtablissement from "../components/RenseignementsEtablissement";
import InstallAppButton from "../components/InstallAppButton";
import { imprimerRecu } from "../utils/imprimerRecu";
import BarreRecherche from "../components/BarreRecherche";
import { filtrer } from "../utils/filtrer";
import { BoutonRapport } from "../components/RapportMois";
import { envoyerRappel, gnfTexte } from "../utils/rappelMessage";
import { cheminConnexion } from "../utils/connexionRetour";
import CarreauPhoto from "../components/CarreauPhoto";
import MediasArticle from "../components/MediasArticle";
import { compressImage } from "../utils/compressImage";
import { uploadMedia } from "../utils/uploadMedia";
import type { EtablissementGestion } from "../types/pro";
import type { ImmoAnnouncement, ImmoDemande, ImmoMaintenance, ImmoPayment, ImmoProperty, ImmoTenant, TableauImmo, BienDemande } from "../types/gestion-immo";
import { ParPage } from "../components/ParPage";

const BASE = (code: string) => `/api/immo-mgmt/${code}`;
const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

type Tab = "dashboard" | "properties" | "demandes" | "tenants" | "payments" | "maintenance" | "announcements" | "settings";
function fmtDate(d: string) { return d ? new Date(d).toLocaleDateString(localeDate()) : "—"; }
function fmtMoney(n: number) { return (Number(n) || 0).toLocaleString("fr-FR") + " GNF"; }

// Photo choisie → image compressée (data URL) envoyée au serveur, qui l'enregistre en base
const lirePhoto = async (f: File) => {
  const petite = await compressImage(f, 1200, 0.82);
  return new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = ko; r.readAsDataURL(petite); });
};
const BIEN_VIDE = { type_bien: "appartement", adresse: "", loyer_mensuel: "" };
const MEDIA_VIDE: { images: string[]; video_url: string; envoi: boolean } = { images: [], video_url: "", envoi: false };
const MAX_PHOTOS = 6;
// Vignettes des photos du formulaire : 3 par ligne
const VIGNETTE = "calc((100% - 16px) / 3)";
const TYPES_BIEN = ["appartement", "maison", "villa", "studio", "chambre", "bureau", "boutique", "magasin", "entrepot", "terrain"];
// Pré-demandes reçues du site
const STATUT_DEMANDE: Record<string, { bg: string; color: string; label: string }> = {
  nouvelle: { bg: "#fef2f2", color: "#b91c1c", label: "Nouvelle" },
  traitee:  { bg: "#f0fdf0", color: "#1a8f1a", label: "Traitée" },
  annulee:  { bg: "#f1f5f9", color: "#64748b", label: "Annulée" },
};
const TYPE_DEMANDE: Record<string, string> = { visite: "🔑 Visite", location: "📝 Location", achat: "🤝 Achat" };

const AMBER = "#b45309";
const AMBER_LIGHT = "#fffbeb";
const AMBER_BORDER = "#fde68a";

const STATUT_PROP: Record<string, { bg: string; color: string; label: string }> = {
  vacant:    { bg: "#fef2f2", color: "#dc2626", label: "Vacant" },
  occupe:    { bg: "#f0fdf0", color: "#1a8f1a", label: "Occupé" },
  travaux:   { bg: "#fff7ed", color: "#ea580c", label: "Travaux" },
  reserve:   { bg: "#eff6ff", color: "#2563eb", label: "Réservé" },
};
const PRIORITE: Record<string, { bg: string; color: string }> = {
  urgente: { bg: "#fef2f2", color: "#dc2626" },
  haute:   { bg: "#fff7ed", color: "#ea580c" },
  normale: { bg: "#f0fdf0", color: "#1a8f1a" },
  basse:   { bg: "#f8fafc", color: "#64748b" },
};

export default function GestionImmobilier() {
  const { tr } = useTraduction()
  const [recherche, setRecherche] = useState("");
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const navigate = useNavigate();
  const user = getSessionUser();

  const [tab, setTab] = useState<Tab>("dashboard");
  useEffect(() => { setRecherche(""); }, [tab]);
  const [tenant, setTenant] = useState<EtablissementGestion | null>(null);
  const [dash, setDash] = useState<TableauImmo | null>(null);
  const [properties, setProperties] = useState<ImmoProperty[]>([]);
  const [tenants, setTenants] = useState<ImmoTenant[]>([]);
  const [payments, setPayments] = useState<ImmoPayment[]>([]);
  const [maintenance, setMaintenance] = useState<ImmoMaintenance[]>([]);
  const [announcements, setAnnouncements] = useState<ImmoAnnouncement[]>([]);
  const [demandes, setDemandes] = useState<ImmoDemande[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [showAddProp, setShowAddProp] = useState(false);
  const [showAddTenant, setShowAddTenant] = useState(false);
  const [showAddPayment, setShowAddPayment] = useState(false);
  const [showAddMaint, setShowAddMaint] = useState(false);
  const [showAddAnn, setShowAddAnn] = useState(false);

  // Ajout d'un bien : lieu, type, prix et photos (ou une vidéo), choisies dès l'ajout
  const [prForm, setPrForm] = useState(BIEN_VIDE);
  const [media, setMedia] = useState(MEDIA_VIDE);
  const choisirMedias = async (fichiers: File[]) => {
    const video = fichiers.find(f => f.type.startsWith("video/"));
    if (video) {
      if (video.size > 200 * 1024 * 1024) { alert(tr("Cette vidéo est trop lourde (200 Mo au maximum). Choisissez une vidéo plus courte.")); return; }
      setMedia(m => ({ ...m, envoi: true }));
      try {
        const url = await uploadMedia(video, "videos");
        setMedia(m => ({ ...m, video_url: url, envoi: false }));
      } catch (e) {
        setMedia(m => ({ ...m, envoi: false }));
        alert(tr("La vidéo n'a pas été envoyée : {cause}. Réessayez.", { cause: (e as Error)?.message || tr("vérifiez la connexion") }));
      }
    }
    const photos = fichiers.filter(f => f.type.startsWith("image/"));
    if (!photos.length) return;
    const lues: string[] = [];
    for (const f of photos) {
      try { lues.push(await lirePhoto(f)); } catch { alert(tr("Une photo n'a pas pu être lue. Essayez une autre image.")); }
    }
    setMedia(m => {
      const images = [...m.images, ...lues].slice(0, MAX_PHOTOS);
      if (m.images.length + lues.length > MAX_PHOTOS) alert(tr("{n} photos au maximum par bien.", { n: MAX_PHOTOS }));
      return { ...m, images };
    });
  };
  const [ltForm, setLtForm] = useState({ nom: "", prenom: "", telephone: "", email: "", cni: "", property_id: "", date_entree: new Date().toISOString().split("T")[0], loyer: "", caution: "" });
  const [pyForm, setPyForm] = useState({ tenant_id: "", property_id: "", montant: "", mois_concerne: new Date().toISOString().slice(0, 7), type_paiement: "especes", statut: "paye", montant_recu: "", notes: "" });
  const [mtForm, setMtForm] = useState({ property_id: "", titre: "", description: "", type_intervention: "reparation", priorite: "normale", cout_estime: "" });
  const [anForm, setAnForm] = useState({ titre: "", contenu: "", type: "general" });

  useEffect(() => {
    if (!user) { navigate(cheminConnexion(), { replace: true }); return; }
    if (!tenantCode) return;
    const h = { Authorization: `Bearer ${localStorage.getItem("token")}` };
    Promise.all([
      fetch(`${BASE(tenantCode)}/info`, { headers: h }).then(r => r.json()),
      fetch(`${BASE(tenantCode)}/dashboard`, { headers: h }).then(r => r.json()),
    ]).then(([info, d]) => {
      if (!info.success) { setError(trHors(info.message || "Accès refusé.")); return; }
      setTenant(info.tenant);
      setDash(d);
    }).catch(() => setError(tr("Erreur de connexion."))).finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tenantCode]);

  useEffect(() => {
    if (!tenantCode || loading || error) return;
    const h = { Authorization: `Bearer ${localStorage.getItem("token")}` };
    // toujours charger biens et locataires (utiles dans les formulaires de paiement)
    fetch(`${BASE(tenantCode)}/properties`, { headers: h }).then(r => r.json()).then(d => d.success && setProperties(d.properties || []));
    fetch(`${BASE(tenantCode)}/tenants`,    { headers: h }).then(r => r.json()).then(d => d.success && setTenants(d.tenants || []));
    if (tab === "payments")      fetch(`${BASE(tenantCode)}/payments`,      { headers: h }).then(r => r.json()).then(d => d.success && setPayments(d.payments || []));
    if (tab === "demandes")      fetch(`${BASE(tenantCode)}/demandes`,      { headers: h }).then(r => r.json()).then(d => d.success && setDemandes(d.demandes || []));
    if (tab === "maintenance")   fetch(`${BASE(tenantCode)}/maintenance`,   { headers: h }).then(r => r.json()).then(d => d.success && setMaintenance(d.maintenance || []));
    if (tab === "announcements") fetch(`${BASE(tenantCode)}/announcements`, { headers: h }).then(r => r.json()).then(d => d.success && setAnnouncements(d.announcements || []));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tab, tenantCode, loading]);

  // Coupure réseau ou réponse illisible : échec affiché, jamais de bouton bloqué.
  const post = async (url: string, body: object) => {
    setSaving(true);
    try {
      const r = await fetch(url, { method: "POST", headers: auth(), body: JSON.stringify(body) });
      const d = await r.json().catch((): null => null);
      if (!d) return { success: false, message: "Erreur de connexion : rien n'a été enregistré." };
      return d;
    } catch {
      return { success: false, message: "Erreur de connexion : rien n'a été enregistré." };
    } finally {
      setSaving(false);
    }
  };
  const del = (url: string) => fetch(url, { method: "DELETE", headers: auth() }).then(r => { if (!r.ok) r.clone().json().catch(() => ({})).then((d) => alert(trHors(d.message || "Erreur : rien n'a été enregistré"))); return r; }, e => { alert(tr("Connexion coupée : rien n'a été enregistré")); throw e; });
  const patch = (url: string, body: object) => fetch(url, { method: "PATCH", headers: auth(), body: JSON.stringify(body) }).then(r => { if (!r.ok) r.clone().json().catch(() => ({})).then((d) => alert(trHors(d.message || "Erreur : rien n'a été enregistré"))); return r; }, e => { alert(tr("Connexion coupée : rien n'a été enregistré")); throw e; });

  // Argent reçu pour un loyer en attente ou partiel
  const encaisserLoyer = async (p: ImmoPayment) => {
    const reste = Number(p.montant || 0) - Number(p.montant_paye || 0);
    const v = prompt(tr("Somme reçue du locataire (GNF)"), String(reste));
    if (v === null) return;
    const r = await fetch(`${BASE(tenantCode!)}/payments/${p.id}/encaisser`, { method: "PUT", headers: auth(), body: JSON.stringify({ montant: Number(v.replace(/\s/g, "")) }) }).then(x => x.json()).catch(() => ({ success: false }));
    if (!r?.success) alert(trHors(r?.message || "Erreur de connexion : rien n'a été enregistré."));
    reloadTab("payments");
  };

  const reloadTab = (t: Tab) => {
    const h = { Authorization: `Bearer ${localStorage.getItem("token")}` };
    if (t === "properties")    fetch(`${BASE(tenantCode!)}/properties`,    { headers: h }).then(r => r.json()).then(d => d.success && setProperties(d.properties || []));
    if (t === "demandes")      fetch(`${BASE(tenantCode!)}/demandes`,      { headers: h }).then(r => r.json()).then(d => d.success && setDemandes(d.demandes || []));
    if (t === "tenants")       fetch(`${BASE(tenantCode!)}/tenants`,       { headers: h }).then(r => r.json()).then(d => d.success && setTenants(d.tenants || []));
    if (t === "payments")      fetch(`${BASE(tenantCode!)}/payments`,      { headers: h }).then(r => r.json()).then(d => d.success && setPayments(d.payments || []));
    if (t === "maintenance")   fetch(`${BASE(tenantCode!)}/maintenance`,   { headers: h }).then(r => r.json()).then(d => d.success && setMaintenance(d.maintenance || []));
    if (t === "announcements") fetch(`${BASE(tenantCode!)}/announcements`, { headers: h }).then(r => r.json()).then(d => d.success && setAnnouncements(d.announcements || []));
    fetch(`${BASE(tenantCode!)}/dashboard`, { headers: h }).then(r => r.json()).then(d => d.success && setDash(d));
  };

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 300 }}>
      <div style={{ width: 36, height: 36, border: "4px solid #fde68a", borderTopColor: AMBER, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
  if (error) return <AccesRefuseGestion message={error} couleur={AMBER} emoji="🏠" />;

  const TABS: { id: Tab; label: string; emoji: string }[] = [
    { id: "dashboard",     label: "Tableau de bord",    emoji: "📊" },
    { id: "properties",   label: "Biens",         emoji: "🏠" },
    { id: "demandes",     label: "Demandes",      emoji: "📩" },
    { id: "tenants",      label: "Locataires",    emoji: "👤" },
    { id: "payments",     label: "Loyers",        emoji: "💰" },
    { id: "maintenance",  label: "Maintenance",   emoji: "🔧" },
    { id: "announcements",label: "Annonces",      emoji: "📢" },
    { id: "settings", label: "Paramètres", emoji: "⚙️" },
  ];

  const inp: React.CSSProperties = { width: "100%", padding: "9px 12px", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: 14, outline: "none", boxSizing: "border-box" };
  const btn = (bg: string): React.CSSProperties => ({ padding: "10px 20px", background: bg, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 600, fontSize: 13 });

  return (
    <div style={{ maxWidth: 960, margin: "0 auto", padding: "24px 16px", fontFamily: "system-ui,sans-serif" }}>
      <DynamicAppManifest
        name={tenant?.name || "Gestion"}
        description={trHors("Gestion immobilier — {a}", { a: tenant?.name || "" })}
        startUrl={`/gestion-immobilier/${tenantCode}`}
        themeColor={AMBER}
      />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}} @keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}} @media(max-width:640px){.gestion-btn-secondary{display:none!important}}`}</style>

      {/* Header */}
      <div className="gestion-entete" style={{ background: "linear-gradient(135deg,#92400e,#b45309)", borderRadius: 16, padding: "20px 24px", marginBottom: 24, display: "flex", alignItems: "center", gap: 16 }}>
        <TenantLogo tenantCode={tenantCode} logoUrl={tenant?.logo_url} fallback="🏠" size={52} radius={12} style={{ background: "rgba(255,255,255,0.15)" }} />
        <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
          <div style={{ fontWeight: 800, color: "white", fontSize: 20, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tenant?.name || trHors("Gestion Immobilière")}</div>
          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.8)", marginTop: 4 }}>{tr("Gestion Interne")}</div>
        </div>
        <div className="gestion-entete-actions" style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          <InstallAppButton name={tenant?.name} logoUrl={tenant?.logo_url} themeColor={AMBER} />
          <button className="gestion-btn-secondary" onClick={() => navigate(`/immobilier/${tenantCode}`)} style={{ background: "rgba(255,255,255,0.15)", color: "white", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 8, padding: "8px 14px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>{tr("🌐 Vitrine")}</button>
          <button onClick={() => goToMoftal(navigate)} title={tr("Retour sur Moftal")} style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", background: "rgba(255,255,255,0.2)", color: "white", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 8, padding: "8px 14px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}><MoftalMark /> Moftal</button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: 6, marginBottom: 24, overflowX: "auto", paddingBottom: 4 }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            style={{ padding: "9px 16px", borderRadius: 10, border: "none", cursor: "pointer", fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", background: tab === t.id ? AMBER : "#f1f5f9", color: tab === t.id ? "white" : "#64748b", transition: "all 0.15s" }}>
            {t.emoji} {tr(t.label)}
          </button>
        ))}
      </div>

      {/* ── DASHBOARD ── */}
      {tab === "dashboard" && dash && (
        <div style={{ animation: "fadeIn 0.2s ease" }}>
          <BoutonRapport base={`/api/immo-mgmt/${tenantCode}`} etablissement={tenant || undefined} couleur={AMBER} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 14, marginBottom: 20 }}>
            {[
              { label: "Biens au total", value: dash.totalProperties ?? 0, color: "#b45309", bg: "#fffbeb",
                icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg> },
              { label: "Biens occupés", value: dash.loyersOccupes ?? 0, color: "#1a8f1a", bg: "#f0fdf0",
                icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg> },
              { label: "Biens vacants", value: dash.propertiesVacantes ?? 0, color: "#dc2626", bg: "#fef2f2",
                icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/></svg> },
              { label: "Maintenance active", value: dash.maintenanceEnCours ?? 0, color: "#7c3aed", bg: "#f5f3ff",
                icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg> },
            ].map(s => (
              <div key={s.label} style={{ background: "white", borderRadius: 12, padding: "16px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", borderLeft: `4px solid ${s.color}`, display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 42, height: 42, borderRadius: 10, background: s.bg, color: s.color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{s.icon}</div>
                <div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: s.color, lineHeight: 1 }}>{s.value}</div>
                  <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>{tr(s.label)}</div>
                </div>
              </div>
            ))}
          </div>
          {/* Loyers Banner */}
          <div style={{ background: "linear-gradient(135deg,#78350f,#b45309)", borderRadius: 14, padding: "20px 24px", marginBottom: 20, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px 20px", color: "white" }}>
            <div style={{ width: 52, height: 52, borderRadius: 12, background: "rgba(255,255,255,0.15)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 4 }}>{tr("Loyers collectés ce mois")}</div>
              <div style={{ fontSize: 28, fontWeight: 800 }}>{fmtMoney(dash.loyersMois)}</div>
            </div>
            <div style={{ textAlign: "right", opacity: 0.9 }}>
              <div style={{ fontSize: 12, marginBottom: 2 }}>{tr("Loyers non soldés (partiels / en attente)")}</div>
              <div style={{ fontWeight: 700, fontSize: 20 }}>{dash.loyersNonPayes ?? 0}</div>
              {dash.loyersNonPayesMontant > 0 && <div style={{ fontSize: 12 }}>{tr("Reste :")} {fmtMoney(dash.loyersNonPayesMontant)}</div>}
            </div>
          </div>
          {/* Quick Actions */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 10, marginBottom: 20 }}>
            {[
              { label: "Ajouter un bien", icon: "🏠", tab: "properties" as Tab },
              { label: "Nouveau locataire", icon: "👤", tab: "tenants" as Tab },
              { label: "Encaisser loyer", icon: "💰", tab: "payments" as Tab },
              { label: "Maintenance", icon: "🔧", tab: "maintenance" as Tab },
            ].map(a => (
              <button key={a.label} onClick={() => setTab(a.tab)}
                style={{ background: "white", border: `1px solid ${AMBER_BORDER}`, borderRadius: 10, padding: "12px 8px", cursor: "pointer", textAlign: "center", transition: "all 0.15s" }}
                onMouseOver={e => (e.currentTarget.style.borderColor = AMBER)}
                onMouseOut={e => (e.currentTarget.style.borderColor = AMBER_BORDER)}>
                <div style={{ fontSize: 22, marginBottom: 4 }}>{a.icon}</div>
                <div style={{ fontSize: 11, fontWeight: 600, color: "#475569" }}>{tr(a.label)}</div>
              </button>
            ))}
          </div>
          {/* Recent Payments */}
          <div style={{ background: "white", borderRadius: 14, padding: "18px 20px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#0f172a" }}>{tr("Derniers paiements")}</h3>
              <button onClick={() => setTab("payments")} style={{ fontSize: 12, color: AMBER, background: "none", border: "none", cursor: "pointer", fontWeight: 600 }}>{tr("Voir tous →")}</button>
            </div>
            {(dash.recentPayments?.length ?? 0) === 0 ? (
              <div style={{ textAlign: "center", padding: "24px 0", color: "#94a3b8" }}>{tr("Aucun paiement récent")}</div>
            ) : dash.recentPayments.map((p) => (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 8, background: AMBER_LIGHT, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>💰</div>
                  <div>
                    <div style={{ fontWeight: 600, color: "#0f172a", fontSize: 13 }}>{p.locataire_nom || "Locataire"}</div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>{fmtDate(p.date_paiement)}</div>
                  </div>
                </div>
                <div style={{ fontWeight: 700, color: "#1a8f1a", fontSize: 13 }}>{fmtMoney(+p.montant)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── BIENS ── */}
      {tab === "properties" && (
        <div style={{ animation: "fadeIn 0.2s ease" }}>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>{tr("🏠 Biens immobiliers (")}{properties.length})</h2>
            <button onClick={() => setShowAddProp(!showAddProp)} style={btn(AMBER)}>{showAddProp ? tr("✕ Annuler") : tr("+ Ajouter")}</button>
          </div>
          {showAddProp && (
            <div style={{ background: AMBER_LIGHT, border: `1px solid ${AMBER_BORDER}`, borderRadius: 12, padding: 18, marginBottom: 18 }}>
              {/* 1. Photos (ou vidéo) du bien : obligatoires, choisies dès l'ajout */}
              <div style={{ fontSize: 13, fontWeight: 700, color: "#92400e", marginBottom: 8 }}>{tr("📷 Photos du bien *")}{" "}<span style={{ fontWeight: 500 }}>{tr("(jusqu'à")}{" "}{MAX_PHOTOS}{tr(", ou une vidéo)")}</span></div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                {media.images.map((src, k) => (
                  <div key={k} style={{ position: "relative", width: VIGNETTE, aspectRatio: "1 / 1", borderRadius: 10, overflow: "hidden", background: "#f1f5f9" }}>
                    <img src={src} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                    {k === 0 && <span style={{ position: "absolute", left: 4, top: 4, background: AMBER, color: "white", fontSize: 10, fontWeight: 700, borderRadius: 6, padding: "2px 6px" }}>{tr("Principale")}</span>}
                    <button type="button" aria-label={tr("Retirer la photo")} onClick={() => setMedia(m => ({ ...m, images: m.images.filter((_, x) => x !== k) }))}
                      style={{ position: "absolute", right: 4, top: 4, width: 26, height: 26, borderRadius: 13, border: "none", background: "rgba(15,23,42,0.7)", color: "white", fontWeight: 800, cursor: "pointer" }}>✕</button>
                  </div>
                ))}
                {media.video_url && (
                  <div style={{ position: "relative", width: VIGNETTE, aspectRatio: "1 / 1", borderRadius: 10, overflow: "hidden", background: "black" }}>
                    <video src={media.video_url} muted autoPlay loop playsInline style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                    <button type="button" aria-label={tr("Retirer la vidéo")} onClick={() => setMedia(m => ({ ...m, video_url: "" }))}
                      style={{ position: "absolute", right: 4, top: 4, width: 26, height: 26, borderRadius: 13, border: "none", background: "rgba(15,23,42,0.7)", color: "white", fontWeight: 800, cursor: "pointer" }}>✕</button>
                  </div>
                )}
                {media.images.length < MAX_PHOTOS && (
                  <label style={{ width: VIGNETTE, boxSizing: "border-box", aspectRatio: "1 / 1", borderRadius: 10, border: `2px dashed ${AMBER}`, background: "white", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: AMBER, fontWeight: 700, fontSize: 12, textAlign: "center", cursor: media.envoi ? "wait" : "pointer", padding: 4 }}>
                    <span style={{ fontSize: 24 }}>{media.envoi ? "⏳" : "＋"}</span>
                    {media.envoi ? tr("Envoi de la vidéo…") : media.images.length ? tr("Ajouter") : tr("Photos / vidéo")}
                    <input type="file" accept="image/*,video/*" data-duree-max-video="5" multiple style={{ display: "none" }} disabled={media.envoi}
                      onChange={e => { const fs = Array.from(e.target.files || []); e.target.value = ""; if (fs.length) choisirMedias(fs); }} />
                  </label>
                )}
              </div>
              {/* 2. Lieu, type, prix : c'est tout */}
              <div style={{ display: "grid", gap: 10, marginBottom: 4 }}>
                <input style={inp} placeholder={tr("📍 Lieu (quartier, ville)")} value={prForm.adresse} onChange={e => setPrForm(p => ({ ...p, adresse: e.target.value }))} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <select style={inp} value={prForm.type_bien} onChange={e => setPrForm(p => ({ ...p, type_bien: e.target.value }))}>
                    {TYPES_BIEN.map(t => <option key={t} value={t}>{libelle(tr, t)}</option>)}
                  </select>
                  <input style={inp} placeholder={tr("Prix (GNF)")} type="number" inputMode="numeric" value={prForm.loyer_mensuel} onChange={e => setPrForm(p => ({ ...p, loyer_mensuel: e.target.value }))} />
                </div>
              </div>
              <button onClick={async () => {
                if (media.envoi) { alert(tr("Attendez la fin de l'envoi de la vidéo.")); return; }
                if (!media.images.length && !media.video_url) { alert(tr("Ajoutez au moins une photo (ou une vidéo) du bien.")); return; }
                const d = await post(`${BASE(tenantCode!)}/properties`, { ...prForm, loyer_mensuel: +prForm.loyer_mensuel || 0, images: media.images, video_url: media.video_url || undefined });
                if (d.success) { setShowAddProp(false); setPrForm(BIEN_VIDE); setMedia(MEDIA_VIDE); reloadTab("properties"); } else alert(trHors(d.message || "Erreur : rien n'a été enregistré"));
              }} disabled={saving || media.envoi} style={{ ...btn(AMBER), marginTop: 10, width: "100%" }}>{saving ? tr("Enregistrement…") : tr("Enregistrer le bien")}</button>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {properties.length === 0 ? <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8" }}>{tr("Aucun bien enregistré")}</div> :
              filtrer(properties, recherche).map(p => {
                const sc = STATUT_PROP[p.statut] || { bg: "#f8fafc", color: "#64748b", label: p.statut };
                return (
                  <div key={p.id} style={{ background: "white", border: `1px solid ${AMBER_BORDER}`, borderRadius: 12, padding: "16px 18px" }}>
                    {/* Case photo : la photo apparaît sur le site */}
                    {p.video_url && !p.image_url ? (
                      <video src={getPhotoUrl(p.video_url) || p.video_url} controls playsInline preload="metadata"
                        style={{ float: "left", marginInlineEnd: 12, width: 120, height: 90, borderRadius: 12, background: "black", objectFit: "cover" }} />
                    ) : (
                      <CarreauPhoto tenantCode={tenantCode!} articleId={p.id} imageUrl={p.image_url} couleur={AMBER}
                        onChange={url => setProperties(xs => xs.map(x => x.id === p.id ? { ...x, image_url: url } : x))}
                        style={{ float: "left", marginInlineEnd: 12 }} />
                    )}
                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15, color: "#0f172a" }}>{p.nom}</div>
                        <div style={{ fontSize: 12, color: "#64748b", marginTop: 3 }}>{libelle(tr, p.type_bien)} · {p.adresse}{p.ville ? ` · ${p.ville}` : ""}</div>
                        {(p.surface || p.nb_pieces) && <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>{p.surface ? `${p.surface} m²` : ""}{p.surface && p.nb_pieces ? " · " : ""}{p.nb_pieces ? tr("{n} pièces", { n: p.nb_pieces }) : ""}</div>}
                        {+p.loyer_mensuel > 0 && <div style={{ fontSize: 13, fontWeight: 700, color: AMBER, marginTop: 6 }}>{fmtMoney(+p.loyer_mensuel)}</div>}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                        <select value={p.statut} onChange={async e => { await patch(`${BASE(tenantCode!)}/properties/${p.id}`, { statut: e.target.value }); reloadTab("properties"); }}
                          style={{ fontSize: 11, fontWeight: 700, background: sc.bg, color: sc.color, border: "none", borderRadius: 6, padding: "4px 8px", cursor: "pointer" }}>
                          {Object.entries(STATUT_PROP).map(([k, v]) => <option key={k} value={k}>{tr(v.label)}</option>)}
                        </select>
                        <ActionsFiche url={`${BASE(tenantCode!)}/properties/${p.id}`} fiche={p} colonnes={["nom", "type_bien", "adresse", "ville", "surface", "nb_pieces", "loyer_mensuel", "charges", "description"]} choix={{ type_bien: TYPES_BIEN }} couleur={AMBER} apres={() => { reloadTab("properties"); }} />
                        <button onClick={async () => { if (confirm(tr("Supprimer ce bien ?"))) { await del(`${BASE(tenantCode!)}/properties/${p.id}`); reloadTab("properties"); } }}
                          style={{ padding: "5px 12px", background: "#fff1f2", color: "#be123c", border: "1px solid #fecdd3", borderRadius: 6, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Supprimer")}</button>
                      </div>
                    </div>
                    {/* Vidéo et message vocal : montrés sur le site avec la photo */}
                    <div style={{ clear: "both", paddingTop: 10 }}>
                      <MediasArticle tenantCode={tenantCode!} articleId={p.id} videoUrl={p.video_url} audioUrl={p.audio_url} couleur={AMBER} taille={56} />
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* ── DEMANDES : pré-demandes envoyées depuis le site ── */}
      {tab === "demandes" && (
        <div style={{ animation: "fadeIn 0.2s ease" }}>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <h2 style={{ margin: "0 0 6px", fontSize: 17, fontWeight: 700, color: "#0f172a" }}>{tr("📩 Demandes reçues du site (")}{demandes.length})</h2>
          <p style={{ margin: "0 0 14px", fontSize: 13, color: "#64748b" }}>{tr("Les visiteurs de votre site choisissent des biens et vous envoient leur demande. Appelez-les puis marquez la demande comme traitée.")}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {demandes.length === 0 ? <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8" }}>{tr("Aucune demande pour l'instant")}</div> :
              <ParPage lignes={filtrer(demandes, recherche)}>{dm => {
                const sc = STATUT_DEMANDE[dm.statut] || STATUT_DEMANDE.nouvelle;
                const biens: BienDemande[] = Array.isArray(dm.biens) ? dm.biens : [];
                return (
                  <div key={dm.id} style={{ background: "white", border: `1px solid ${dm.statut === "nouvelle" ? "#fecaca" : AMBER_BORDER}`, borderRadius: 12, padding: "14px 16px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15, color: "#0f172a" }}>{dm.client_nom}</div>
                        <a href={`tel:${dm.client_telephone}`} style={{ fontSize: 14, fontWeight: 700, color: AMBER, textDecoration: "none" }}>📞 {dm.client_telephone}</a>
                        <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{tr(TYPE_DEMANDE[dm.type_demande] || dm.type_demande)} · {fmtDate(dm.created_at)}</div>
                      </div>
                      <span style={{ fontSize: 11, fontWeight: 700, background: sc.bg, color: sc.color, borderRadius: 6, padding: "4px 8px" }}>{tr(sc.label)}</span>
                    </div>
                    <div style={{ marginTop: 10, display: "grid", gap: 4 }}>
                      {biens.map((bn, k) => (
                        <div key={k} style={{ fontSize: 13, color: "#334155" }}>🏠 <b>{bn.nom}</b>{bn.prix ? ` — ${fmtMoney(+bn.prix)}` : ""}</div>
                      ))}
                    </div>
                    {dm.message && <div style={{ marginTop: 8, fontSize: 13, color: "#475569", background: "#f8fafc", borderRadius: 8, padding: "8px 10px" }}>{dm.message}</div>}
                    <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                      {dm.statut !== "traitee" && (
                        <button onClick={async () => { const r = await patch(`${BASE(tenantCode!)}/demandes/${dm.id}`, { statut: "traitee" }); if (r.ok) reloadTab("demandes"); }}
                          style={{ ...btn("#1a8f1a"), padding: "7px 14px" }}>{tr("✓ Traitée")}</button>
                      )}
                      {dm.statut === "nouvelle" && (
                        <button onClick={async () => { if (!confirm(tr("Annuler cette demande ?"))) return; const r = await patch(`${BASE(tenantCode!)}/demandes/${dm.id}`, { statut: "annulee" }); if (r.ok) reloadTab("demandes"); }}
                          style={{ padding: "7px 14px", background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 600, fontSize: 13 }}>{tr("Annuler")}</button>
                      )}
                    </div>
                  </div>
                );
              }}</ParPage>}
          </div>
        </div>
      )}

      {/* ── LOCATAIRES ── */}
      {tab === "tenants" && (
        <div style={{ animation: "fadeIn 0.2s ease" }}>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>{tr("👤 Locataires (")}{tenants.length})</h2>
            <button onClick={() => setShowAddTenant(!showAddTenant)} style={btn(AMBER)}>{showAddTenant ? tr("✕ Annuler") : tr("+ Ajouter")}</button>
          </div>
          {showAddTenant && (
            <div style={{ background: AMBER_LIGHT, border: `1px solid ${AMBER_BORDER}`, borderRadius: 12, padding: 18, marginBottom: 18 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                <input style={inp} placeholder={tr("Nom *")} value={ltForm.nom} onChange={e => setLtForm(p => ({ ...p, nom: e.target.value }))} />
                <input style={inp} placeholder={tr("Prénom")} value={ltForm.prenom} onChange={e => setLtForm(p => ({ ...p, prenom: e.target.value }))} />
                <input style={inp} placeholder={tr("Téléphone")} value={ltForm.telephone} onChange={e => setLtForm(p => ({ ...p, telephone: e.target.value }))} />
                <input style={inp} placeholder={tr("Email")} value={ltForm.email} onChange={e => setLtForm(p => ({ ...p, email: e.target.value }))} />
                <input style={inp} placeholder={tr("CNI / Pièce d'identité")} value={ltForm.cni} onChange={e => setLtForm(p => ({ ...p, cni: e.target.value }))} />
                <select style={inp} value={ltForm.property_id} onChange={e => setLtForm(p => ({ ...p, property_id: e.target.value }))}>
                  <option value="">{tr("-- Bien associé --")}</option>
                  {properties.filter(p => p.statut !== "occupe").map(p => <option key={p.id} value={p.id}>{p.nom}</option>)}
                </select>
                <input style={inp} placeholder={tr("Loyer mensuel (GNF)")} type="number" value={ltForm.loyer} onChange={e => setLtForm(p => ({ ...p, loyer: e.target.value }))} />
                <input style={inp} placeholder={tr("Caution (GNF)")} type="number" value={ltForm.caution} onChange={e => setLtForm(p => ({ ...p, caution: e.target.value }))} />
                <input style={inp} type="date" value={ltForm.date_entree} onChange={e => setLtForm(p => ({ ...p, date_entree: e.target.value }))} />
              </div>
              <button onClick={async () => {
                if (!ltForm.nom) { alert(tr("Remplissez le nom.")); return; }
                const d = await post(`${BASE(tenantCode!)}/tenants`, { ...ltForm, loyer: +ltForm.loyer || 0, caution: +ltForm.caution || 0, property_id: ltForm.property_id || null });
                if (d.success) { setShowAddTenant(false); setLtForm({ nom: "", prenom: "", telephone: "", email: "", cni: "", property_id: "", date_entree: new Date().toISOString().split("T")[0], loyer: "", caution: "" }); reloadTab("tenants"); } else alert(trHors(d.message || "Erreur : rien n'a été enregistré"));
              }} disabled={saving} style={btn(AMBER)}>{saving ? tr("Enregistrement…") : tr("Enregistrer")}</button>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {tenants.length === 0 ? <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8" }}>{tr("Aucun locataire enregistré")}</div> :
              filtrer(tenants, recherche).map(t => (
                <div key={t.id} style={{ background: "white", border: `1px solid ${AMBER_BORDER}`, borderRadius: 12, padding: "16px 18px" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15, color: "#0f172a" }}>{t.prenom ? `${t.prenom} ${t.nom}` : t.nom}</div>
                      {t.telephone && <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>📞 {t.telephone}</div>}
                      {t.property_nom && <div style={{ fontSize: 12, color: "#64748b" }}>🏠 {t.property_nom}</div>}
                      {+t.loyer > 0 && <div style={{ fontSize: 13, fontWeight: 700, color: AMBER, marginTop: 4 }}>{fmtMoney(+t.loyer)}{tr("/mois")}</div>}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <select aria-label={tr("Changer de bien")} value={t.property_id ?? ""} style={{ ...inp, width: "auto", maxWidth: 170, padding: "4px 8px", fontSize: 12 }}
                      onChange={async e => {
                        const ok = await envoyerGestion(`${BASE(tenantCode!)}/tenants/${t.id}/bien`, { method: "PUT", headers: auth(), body: JSON.stringify({ property_id: e.target.value || null }) });
                        if (ok) { reloadTab("tenants"); reloadTab("properties"); }
                      }}>
                      <option value="">{tr("-- Bien associé --")}</option>
                      {properties.filter(p => p.statut !== "occupe" || p.id === t.property_id).map(p => <option key={p.id} value={p.id}>{p.nom}</option>)}
                    </select>
                    <ActionsFiche url={`${BASE(tenantCode!)}/tenants/${t.id}`} fiche={t} colonnes={["nom", "prenom", "telephone", "email", "cni", "date_entree", "loyer", "caution"]} couleur={AMBER} apres={() => { reloadTab("tenants"); }} />
                    <button onClick={async () => { if (confirm(tr("Retirer ce locataire ?"))) { await del(`${BASE(tenantCode!)}/tenants/${t.id}`); reloadTab("tenants"); } }}
                      style={{ padding: "5px 12px", background: "#fff1f2", color: "#be123c", border: "1px solid #fecdd3", borderRadius: 6, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Retirer")}</button>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ── PAIEMENTS LOYERS ── */}
      {tab === "payments" && (
        <div style={{ animation: "fadeIn 0.2s ease" }}>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>{tr("💰 Paiements de loyers (")}{payments.length})</h2>
            <button onClick={() => setShowAddPayment(!showAddPayment)} style={btn(AMBER)}>{showAddPayment ? tr("✕ Annuler") : tr("+ Encaisser")}</button>
          </div>
          {showAddPayment && (
            <div style={{ background: AMBER_LIGHT, border: `1px solid ${AMBER_BORDER}`, borderRadius: 12, padding: 18, marginBottom: 18 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                <select style={inp} value={pyForm.tenant_id} onChange={e => setPyForm(p => ({ ...p, tenant_id: e.target.value }))}>
                  <option value="">{tr("-- Locataire --")}</option>
                  {tenants.map(t => <option key={t.id} value={t.id}>{t.prenom ? `${t.prenom} ${t.nom}` : t.nom}</option>)}
                </select>
                <select style={inp} value={pyForm.property_id} onChange={e => setPyForm(p => ({ ...p, property_id: e.target.value }))}>
                  <option value="">{tr("-- Bien --")}</option>
                  {properties.map(p => <option key={p.id} value={p.id}>{p.nom}</option>)}
                </select>
                <input style={inp} placeholder={tr("Montant (GNF)")} type="number" value={pyForm.montant} onChange={e => setPyForm(p => ({ ...p, montant: e.target.value }))} />
                <input style={inp} type="month" value={pyForm.mois_concerne} onChange={e => setPyForm(p => ({ ...p, mois_concerne: e.target.value }))} />
                <select style={inp} value={pyForm.type_paiement} onChange={e => setPyForm(p => ({ ...p, type_paiement: e.target.value }))}>
                  {["especes","virement","mobile_money","orange_money","cheque"].map(m => <option key={m} value={m}>{libelle(tr, m)}</option>)}
                </select>
                <select style={inp} value={pyForm.statut} onChange={e => setPyForm(p => ({ ...p, statut: e.target.value }))}>
                  <option value="paye">{tr("Payé")}</option>
                  <option value="partiel">{tr("Partiel")}</option>
                  <option value="en_attente">{tr("En attente")}</option>
                </select>
                {pyForm.statut === "partiel" && <input style={inp} placeholder={tr("Somme déjà reçue (GNF) *")} type="number" value={pyForm.montant_recu} onChange={e => setPyForm(p => ({ ...p, montant_recu: e.target.value }))} />}
              </div>
              <button onClick={async () => {
                if (!pyForm.montant) { alert(tr("Remplissez le montant.")); return; }
                const d = await post(`${BASE(tenantCode!)}/payments`, { ...pyForm, montant: +pyForm.montant, montant_recu: +pyForm.montant_recu || 0, tenant_id: pyForm.tenant_id || null, property_id: pyForm.property_id || null });
                if (d.success) { setShowAddPayment(false); setPyForm({ tenant_id: "", property_id: "", montant: "", mois_concerne: new Date().toISOString().slice(0, 7), type_paiement: "especes", statut: "paye", montant_recu: "", notes: "" }); reloadTab("payments"); } else alert(trHors(d.message || "Erreur : rien n'a été enregistré"));
              }} disabled={saving} style={btn(AMBER)}>{saving ? tr("Enregistrement…") : tr("Enregistrer")}</button>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {payments.length === 0 ? <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8" }}>{tr("Aucun paiement enregistré")}</div> :
              <ParPage lignes={filtrer(payments, recherche)}>{p => (
                <div key={p.id} style={{ background: "white", border: `1px solid ${AMBER_BORDER}`, borderRadius: 10, padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14, color: "#0f172a" }}>{p.locataire_nom || "—"}{p.locataire_prenom ? ` ${p.locataire_prenom}` : ""}</div>
                    <div style={{ fontSize: 12, color: "#64748b" }}>{p.property_nom || ""} · {p.mois_concerne || fmtDate(p.date_paiement)}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: "#1a8f1a" }}>{fmtMoney(+p.montant)}</div>
                    {p.statut === "partiel" && <div style={{ fontSize: 11, color: "#b45309" }}>{tr("Reçu :")} {fmtMoney(Number(p.montant_paye || 0))} · {tr("Reste :")} {fmtMoney(Number(p.montant || 0) - Number(p.montant_paye || 0))}</div>}
                    {p.statut !== "paye" && <button onClick={() => encaisserLoyer(p)} style={{ ...btn(AMBER), display: "block", marginLeft: "auto", marginTop: 4, fontSize: 11, padding: "4px 10px" }}>{tr("💰 Encaisser")}</button>}
                    <ActionsFiche url={`${BASE(tenantCode!)}/payments/${p.id}`} fiche={p} colonnes={["montant", "mois_concerne", "type_paiement", "notes"]} choix={{ type_paiement: ["especes", "virement", "mobile_money", "orange_money", "cheque"] }} couleur={AMBER} apres={() => { reloadTab("payments"); }} supprimer="Supprimer ce loyer ?" style={{ margin: "4px 0" }} />
                    {p.statut !== "paye" && <button onClick={() => envoyerRappel(tenantCode, p.locataire_tel, `Bonjour ${[p.locataire_prenom, p.locataire_nom].filter(Boolean).join(" ")}, ${tenant?.name || "votre agence"} vous rappelle le loyer de ${p.mois_concerne || "ce mois"}${p.property_nom ? ` (${p.property_nom})` : ""} : ${gnfTexte(+p.montant - (+p.montant_paye || 0))}. Merci de régulariser dès que possible.`)} style={{ display: "block", marginLeft: "auto", marginBottom: 4, fontSize: 11, border: "1px solid #bbf7d0", background: "#f0fdf4", color: "#15803d", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontWeight: 600 }}>{tr("📲 Rappel")}</button>}
                    <button onClick={() => imprimerRecu({
                      titre: p.statut === "paye" ? "Quittance de loyer" : "Reçu de paiement", numero: p.id, date: p.date_paiement, etablissement: tenant || {}, couleur: AMBER,
                      client: [p.locataire_nom, p.locataire_prenom].filter(Boolean).join(" ") || "Locataire",
                      details: [{ label: "Bien loué", valeur: p.property_nom || "—" }, { label: "Période", valeur: p.mois_concerne || "—" }],
                      lignes: [{ libelle: trHors("Loyer {a}", { a: p.mois_concerne || "" }).trim(), montant: p.montant }],
                      total: p.montant, paye: p.montant_paye, modePaiement: libelle(tr, p.type_paiement), note: p.notes,
                    })} style={{ display: "block", marginLeft: "auto", marginBottom: 4, fontSize: 11, border: "1px solid #e2e8f0", background: "#f8fafc", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontWeight: 600 }}>🖨 {p.statut === "paye" ? tr("Quittance") : tr("Reçu")}</button>
                    <span style={{ fontSize: 10, fontWeight: 600, background: p.statut === "paye" ? "#f0fdf0" : "#fffbeb", color: p.statut === "paye" ? "#1a8f1a" : "#b45309", padding: "2px 8px", borderRadius: 6 }}>{libelle(tr, p.statut)}</span>
                  </div>
                </div>
              )}</ParPage>}
          </div>
        </div>
      )}

      {/* ── MAINTENANCE ── */}
      {tab === "maintenance" && (
        <div style={{ animation: "fadeIn 0.2s ease" }}>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>{tr("🔧 Maintenance (")}{maintenance.length})</h2>
            <button onClick={() => setShowAddMaint(!showAddMaint)} style={btn(AMBER)}>{showAddMaint ? tr("✕ Annuler") : tr("+ Signaler")}</button>
          </div>
          {showAddMaint && (
            <div style={{ background: AMBER_LIGHT, border: `1px solid ${AMBER_BORDER}`, borderRadius: 12, padding: 18, marginBottom: 18 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                <select style={inp} value={mtForm.property_id} onChange={e => setMtForm(p => ({ ...p, property_id: e.target.value }))}>
                  <option value="">{tr("-- Bien concerné --")}</option>
                  {properties.map(p => <option key={p.id} value={p.id}>{p.nom}</option>)}
                </select>
                <select style={inp} value={mtForm.type_intervention} onChange={e => setMtForm(p => ({ ...p, type_intervention: e.target.value }))}>
                  {["reparation","peinture","plomberie","electricite","menuiserie","nettoyage","autre"].map(t => <option key={t} value={t}>{libelle(tr, t)}</option>)}
                </select>
                <input style={inp} placeholder={tr("Titre de l'intervention *")} value={mtForm.titre} onChange={e => setMtForm(p => ({ ...p, titre: e.target.value }))} />
                <select style={inp} value={mtForm.priorite} onChange={e => setMtForm(p => ({ ...p, priorite: e.target.value }))}>
                  <option value="urgente">{tr("Urgente")}</option>
                  <option value="haute">{tr("Haute")}</option>
                  <option value="normale">{tr("Normale")}</option>
                  <option value="basse">{tr("Basse")}</option>
                </select>
                <input style={inp} placeholder={tr("Coût estimé (GNF)")} type="number" value={mtForm.cout_estime} onChange={e => setMtForm(p => ({ ...p, cout_estime: e.target.value }))} />
              </div>
              <textarea style={{ ...inp, minHeight: 64, resize: "vertical" }} placeholder={tr("Description")} value={mtForm.description} onChange={e => setMtForm(p => ({ ...p, description: e.target.value }))} />
              <button onClick={async () => {
                if (!mtForm.titre) { alert(tr("Remplissez le titre.")); return; }
                const d = await post(`${BASE(tenantCode!)}/maintenance`, { ...mtForm, property_id: mtForm.property_id || null, cout_estime: +mtForm.cout_estime || 0 });
                if (d.success) { setShowAddMaint(false); setMtForm({ property_id: "", titre: "", description: "", type_intervention: "reparation", priorite: "normale", cout_estime: "" }); reloadTab("maintenance"); } else alert(trHors(d.message || "Erreur : rien n'a été enregistré"));
              }} disabled={saving} style={{ ...btn(AMBER), marginTop: 10 }}>{saving ? tr("Enregistrement…") : tr("Enregistrer")}</button>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {maintenance.length === 0 ? <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8" }}>{tr("Aucune intervention signalée")}</div> :
              filtrer(maintenance, recherche).map(m => {
                const pr = PRIORITE[m.priorite] || { bg: "#f8fafc", color: "#64748b" };
                return (
                  <div key={m.id} style={{ background: "white", border: `1px solid ${AMBER_BORDER}`, borderRadius: 12, padding: "16px 18px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div>
                        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
                          <span style={{ fontWeight: 700, fontSize: 14, color: "#0f172a" }}>{m.titre}</span>
                          <span style={{ fontSize: 10, fontWeight: 700, background: pr.bg, color: pr.color, padding: "2px 8px", borderRadius: 6 }}>{libelle(tr, m.priorite)}</span>
                        </div>
                        {m.property_nom && <div style={{ fontSize: 12, color: "#64748b" }}>🏠 {m.property_nom}</div>}
                        {m.description && <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>{m.description}</div>}
                        {+m.cout_estime > 0 && <div style={{ fontSize: 12, color: AMBER, marginTop: 4, fontWeight: 600 }}>{tr("Coût estimé :")}{" "}{fmtMoney(+m.cout_estime)}</div>}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, alignItems: "center" }}>
                        <ActionsFiche url={`${BASE(tenantCode!)}/maintenance/${m.id}`} fiche={m} colonnes={["titre", "description", "type_intervention", "priorite", "cout_estime"]} choix={{ priorite: ["urgente", "haute", "normale", "basse"] }} couleur={AMBER} apres={() => { reloadTab("maintenance"); }} supprimer="Supprimer cette intervention ?" />
                        <select value={m.statut} onChange={async e => { await patch(`${BASE(tenantCode!)}/maintenance/${m.id}`, { statut: e.target.value }); reloadTab("maintenance"); }}
                          style={{ fontSize: 11, border: "1px solid #e2e8f0", borderRadius: 6, padding: "4px 8px", cursor: "pointer" }}>
                          <option value="en_cours">{tr("En cours")}</option>
                          <option value="termine">{tr("Terminé")}</option>
                          <option value="annule">{tr("Annulé")}</option>
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* ── ANNONCES ── */}
      {tab === "announcements" && (
        <div style={{ animation: "fadeIn 0.2s ease" }}>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>{tr("📢 Annonces (")}{announcements.length})</h2>
            <button onClick={() => setShowAddAnn(!showAddAnn)} style={btn(AMBER)}>{showAddAnn ? tr("✕ Annuler") : tr("+ Publier")}</button>
          </div>
          {showAddAnn && (
            <div style={{ background: AMBER_LIGHT, border: `1px solid ${AMBER_BORDER}`, borderRadius: 12, padding: 18, marginBottom: 18 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <input style={inp} placeholder={tr("Titre *")} value={anForm.titre} onChange={e => setAnForm(p => ({ ...p, titre: e.target.value }))} />
                <select style={inp} value={anForm.type} onChange={e => setAnForm(p => ({ ...p, type: e.target.value }))}>
                  {["general","bien_disponible","hausse_loyer","travaux","avis_locataires"].map(t => <option key={t} value={t}>{libelle(tr, t)}</option>)}
                </select>
                <textarea style={{ ...inp, minHeight: 80, resize: "vertical" }} placeholder={tr("Contenu *")} value={anForm.contenu} onChange={e => setAnForm(p => ({ ...p, contenu: e.target.value }))} />
              </div>
              <button onClick={async () => {
                if (!anForm.titre || !anForm.contenu) { alert(tr("Remplissez le titre et le contenu.")); return; }
                const d = await post(`${BASE(tenantCode!)}/announcements`, anForm);
                if (d.success) { setShowAddAnn(false); setAnForm({ titre: "", contenu: "", type: "general" }); reloadTab("announcements"); } else alert(trHors(d.message || "Erreur : rien n'a été enregistré"));
              }} disabled={saving} style={{ ...btn(AMBER), marginTop: 10 }}>{saving ? tr("Publication…") : tr("Publier")}</button>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {announcements.length === 0 ? <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8" }}>{tr("Aucune annonce publiée")}</div> :
              filtrer(announcements, recherche).map(a => (
                <div key={a.id} style={{ background: "white", border: `1px solid ${AMBER_BORDER}`, borderRadius: 12, padding: "16px 18px" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: "#0f172a" }}>{a.titre}</div>
                      <div style={{ fontSize: 13, color: "#64748b", marginTop: 4 }}>{a.contenu}</div>
                      <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 6 }}>{fmtDate(a.created_at)}</div>
                    </div>
                    <ActionsFiche url={`${BASE(tenantCode!)}/announcements/${a.id}`} fiche={a} colonnes={["titre", "contenu", "type"]} choix={{ type: ["general", "bien_disponible", "hausse_loyer", "travaux", "avis_locataires"] }} couleur={AMBER} apres={() => { reloadTab("announcements"); }} supprimer="Supprimer cette annonce ?" texteSupprimer="Retirer" />
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
      {/* ── PARAMÈTRES : identifiant, renseignements, langue, abonnement ── */}
      {tab === "settings" && (
        <div style={{ animation: "fadeIn 0.2s ease", maxWidth: 640, display: "grid", gap: 16 }}>
          <TenantCodeCard code={tenantCode} />
          <RenseignementsEtablissement base={BASE(tenantCode!)} tenantCode={tenantCode} tenant={tenant} couleur={AMBER} emoji="🏠"
            titre="Renseignements de l'agence" nomLabel="Nom de l'agence *" descriptionAide="Vos biens, vos quartiers…"
            horairesAide="Ex : Lun-Sam 8h-18h" onSaved={setTenant} />
          <ParametreLangue />
          <ParametresEspacePro />
        </div>
      )}
    </div>
  );
}
