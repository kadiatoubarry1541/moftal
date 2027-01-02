import { trHors, localeDate } from "../i18n/traduction";
import { useState, useEffect } from "react";
import { useTraduction } from "../i18n/traduction";
import AccesRefuseGestion from "../components/AccesRefuseGestion";
import { useParams, useNavigate } from "react-router-dom";
import { getSessionUser } from "../utils/auth";
import DynamicAppManifest from "../components/DynamicAppManifest";
import { TenantLogo, MoftalMark, TenantCodeCard } from "../components/GestionBrand";
import ActionsFiche from "../components/ActionsFiche";
import { libelle } from "../utils/libelles";
import { goToMoftal } from "../utils/goToMoftal";
import ParametreLangue from "../components/ParametreLangue";
import ParametresEspacePro from "../components/ParametresEspacePro";
import RenseignementsEtablissement from "../components/RenseignementsEtablissement";
import InstallAppButton from "../components/InstallAppButton";
import { envoyerGestion } from "../utils/envoyerGestion";
import { imprimerRecu } from "../utils/imprimerRecu";
import BarreRecherche from "../components/BarreRecherche";
import { filtrer } from "../utils/filtrer";
import { BoutonRapport } from "../components/RapportMois";
import { cheminConnexion } from "../utils/connexionRetour";
import CarreauPhoto from "../components/CarreauPhoto";
import MediasArticle from "../components/MediasArticle";
import type { EtablissementGestion, ReponseServeur } from "../types/pro";
import type { ArtisanAnnouncement, ArtisanClient, ArtisanIntervention, ArtisanService, TableauArtisan } from "../types/gestion-artisan";
import { ParPage } from "../components/ParPage";

const BASE = (code: string) => `/api/artisan-mgmt/${code}`;
const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

type Tab = "dashboard" | "interventions" | "services" | "clients" | "announcements" | "settings";
function fmtDate(d: string) { return d ? new Date(d).toLocaleDateString(localeDate()) : "—"; }
function fmtMoney(n: number) { return (Number(n) || 0).toLocaleString("fr-FR") + " GNF"; }

const COLOR     = "#d97706";
const COLOR_BG  = "#fffbeb";
const COLOR_BDR = "#fde68a";
const GRADIENT  = "linear-gradient(135deg,#d97706,#f59e0b)";

const STATUT_INT: Record<string, { bg: string; color: string; label: string }> = {
  en_attente:   { bg: "#fffbeb", color: "#b45309",  label: "En attente" },
  confirmee:    { bg: "#eff6ff", color: "#2563eb",  label: "Confirmée" },
  en_cours:     { bg: "#f0fdf0", color: "#1a8f1a",  label: "En cours" },
  terminee:     { bg: "#f0fdf0", color: "#156315",  label: "Terminée" },
  annulee:      { bg: "#fef2f2", color: "#dc2626",  label: "Annulée" },
};
const PRIORITE: Record<string, { color: string; label: string }> = {
  urgente: { color: "#dc2626", label: "🔴 Urgente" },
  haute:   { color: "#ea580c", label: "🟠 Haute" },
  normale: { color: "#1a8f1a", label: "🟢 Normale" },
  basse:   { color: "#64748b", label: "⚪ Basse" },
};

export default function GestionArtisan() {
  const { tr } = useTraduction()
  const [recherche, setRecherche] = useState("");
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const navigate = useNavigate();
  const user = getSessionUser();

  const [tab, setTab]                       = useState<Tab>("dashboard");
  useEffect(() => { setRecherche(""); }, [tab]);
  const [tenant, setTenant]                 = useState<EtablissementGestion | null>(null);
  const [dash, setDash]                     = useState<TableauArtisan | null>(null);
  const [interventions, setInterventions]   = useState<ArtisanIntervention[]>([]);
  const [services, setServices]             = useState<ArtisanService[]>([]);
  const [clients, setClients]               = useState<ArtisanClient[]>([]);
  const [announcements, setAnnouncements]   = useState<ArtisanAnnouncement[]>([]);
  const [loading, setLoading]               = useState(true);
  const [error, setError]                   = useState("");
  const [saving, setSaving]                 = useState(false);
  const [filterStatut, setFilterStatut]     = useState("tous");

  const [showAddInt, setShowAddInt]         = useState(false);
  const [showAddSvc, setShowAddSvc]         = useState(false);
  const [showAddCli, setShowAddCli]         = useState(false);
  const [showAddAnn, setShowAddAnn]         = useState(false);

  const [intForm, setIntForm] = useState({ client_id: "", service_id: "", titre: "", description: "", adresse: "", date_debut: "", cout_estime: "", priorite: "normale", notes: "" });
  const [svcForm, setSvcForm] = useState({ nom: "", categorie: "Plomberie", prix_base: "", description: "", zone_intervention: "" });
  const [cliForm, setCliForm] = useState({ nom: "", telephone: "", adresse: "", email: "" });
  const [annForm, setAnnForm] = useState({ titre: "", contenu: "", type: "general" });

  const b = BASE;

  useEffect(() => {
    if (!user) { navigate(cheminConnexion(), { replace: true }); return; }
    if (!tenantCode) return;
    loadAll();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tenantCode]);

  useEffect(() => {
    if (!tenantCode || loading) return;
    if (tab === "interventions") { loadServices(); loadClients(); }
    if (tab === "services")      loadServices();
    if (tab === "clients")       loadClients();
    if (tab === "announcements") loadAnnouncements();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tab, tenantCode, loading]);

  // Liste des interventions : rechargée aussi quand on change le filtre de statut.
  useEffect(() => {
    if (!tenantCode || loading || tab !== "interventions") return;
    loadInterventions();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tab, tenantCode, loading, filterStatut]);

  // Chiffres du tableau de bord, sans recharger toute la page
  async function loadDash() {
    const d = await fetch(`${BASE(tenantCode!)}/dashboard`, { headers: auth() }).then(r => r.json()).catch((): null => null);
    if (d?.success) setDash(d);
  }

  async function loadAll() {
    setLoading(true);
    try {
      const [infoRes, dashRes] = await Promise.all([
        fetch(`${b(tenantCode!)}/info`, { headers: auth() }),
        fetch(`${b(tenantCode!)}/dashboard`, { headers: auth() }),
      ]);
      const info = await infoRes.json();
      if (!info.success) { setError(trHors(info.message || "Accès refusé")); setLoading(false); return; }
      setTenant(info.tenant);
      const d = await dashRes.json();
      if (d.success) setDash(d);
    } catch { setError(tr("Erreur de connexion")); }
    setLoading(false);
  }

  async function loadInterventions() {
    const url = filterStatut !== "tous" ? `${b(tenantCode!)}/interventions?statut=${filterStatut}` : `${b(tenantCode!)}/interventions`;
    const r = await fetch(url, { headers: auth() }); const d = await r.json(); if (d.success) setInterventions(d.interventions || []);
  }
  async function loadServices()      { const r = await fetch(`${b(tenantCode!)}/services`,      { headers: auth() }); const d = await r.json(); if (d.success) setServices(d.services || []); }
  async function loadClients()       { const r = await fetch(`${b(tenantCode!)}/clients`,       { headers: auth() }); const d = await r.json(); if (d.success) setClients(d.clients || []); }
  async function loadAnnouncements() { const r = await fetch(`${b(tenantCode!)}/announcements`, { headers: auth() }); const d = await r.json(); if (d.success) setAnnouncements(d.announcements || []); }

  // Envoi d'un formulaire : en cas de coupure ou de réponse illisible, on renvoie
  // une erreur (jamais de faux succès) et le bouton est toujours débloqué.
  async function poster(url: string, body: object): Promise<ReponseServeur> {
    setSaving(true);
    try {
      const r = await fetch(url, { method: "POST", headers: auth(), body: JSON.stringify(body) });
      const d = await r.json().catch((): null => null);
      if (!d) return { success: false, message: "Erreur de connexion : rien n'a été enregistré." };
      if (!r.ok && d.success !== false) return { ...d, success: false };
      return d;
    } catch {
      return { success: false, message: "Erreur de connexion : rien n'a été enregistré." };
    } finally {
      setSaving(false);
    }
  }

  async function saveIntervention() {
    if (!intForm.titre) return alert(tr("Titre requis"));
    const d = await poster(`${b(tenantCode!)}/interventions`, intForm);
    if (d.success) { setShowAddInt(false); setIntForm({ client_id: "", service_id: "", titre: "", description: "", adresse: "", date_debut: "", cout_estime: "", priorite: "normale", notes: "" }); loadInterventions(); loadAll(); }
    else alert(trHors(d.message || "Erreur : rien n'a été enregistré."));
  }

  async function patchIntervention(id: number, statut: string, cout_reel?: string) {
    const body: { statut: string; cout_reel?: string } = { statut };
    if (cout_reel !== undefined) body.cout_reel = cout_reel;
    if (!(await envoyerGestion(`${b(tenantCode!)}/interventions/${id}`, { method: "PATCH", headers: auth(), body: JSON.stringify(body) }))) { return; }
    loadInterventions(); loadAll();
  }

  async function terminerIntervention(id: number) {
    // Pré-rempli avec le coût estimé : l'artisan n'a qu'à confirmer ou corriger.
    const estime = interventions.find(i => i.id === id)?.cout_estime;
    const cout = prompt(trHors("Coût réel de l'intervention (GNF) :"), String(estime ?? 0));
    if (cout === null) return;
    await patchIntervention(id, "terminee", cout);
  }

  async function saveService() {
    if (!svcForm.nom) return alert(tr("Nom requis"));
    const d = await poster(`${b(tenantCode!)}/services`, svcForm);
    if (d.success) { setShowAddSvc(false); setSvcForm({ nom: "", categorie: "Plomberie", prix_base: "", description: "", zone_intervention: "" }); loadServices(); }
    else alert(trHors(d.message || "Erreur : rien n'a été enregistré."));
  }

  async function deleteService(id: number) {
    if (!confirm(tr("Supprimer ce service ?"))) return;
    if (!(await envoyerGestion(`${b(tenantCode!)}/services/${id}`, { method: "DELETE", headers: auth() }))) { return; }
    loadServices();
  }

  async function saveClient() {
    if (!cliForm.nom) return alert(tr("Nom requis"));
    const d = await poster(`${b(tenantCode!)}/clients`, cliForm);
    if (d.success) { setShowAddCli(false); setCliForm({ nom: "", telephone: "", adresse: "", email: "" }); loadClients(); }
    else alert(trHors(d.message || "Erreur : rien n'a été enregistré."));
  }

  async function saveAnn() {
    if (!annForm.titre || !annForm.contenu) return alert(tr("Titre et contenu requis"));
    const d = await poster(`${b(tenantCode!)}/announcements`, annForm);
    if (d.success) { setShowAddAnn(false); setAnnForm({ titre: "", contenu: "", type: "general" }); loadAnnouncements(); }
    else alert(trHors(d.message || "Erreur : rien n'a été enregistré."));
  }

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 300 }}>
      <div style={{ width: 36, height: 36, border: `4px solid ${COLOR_BDR}`, borderTopColor: COLOR, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
  if (error) return <AccesRefuseGestion message={error} couleur={COLOR} emoji="🔧" />;

  const TABS: { id: Tab; label: string; emoji: string }[] = [
    { id: "dashboard",     label: "Tableau de bord",      emoji: "📊" },
    { id: "interventions", label: "Interventions",  emoji: "🔧" },
    { id: "services",      label: "Services",       emoji: "⚙️" },
    { id: "clients",       label: "Clients",        emoji: "👤" },
    { id: "announcements", label: "Annonces",       emoji: "📣" },
    { id: "settings", label: "Paramètres", emoji: "⚙️" },
  ];

  const inp: React.CSSProperties = { width: "100%", padding: "8px 12px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: 14, boxSizing: "border-box" };
  const btn = (bg: string, color = "white"): React.CSSProperties => ({ padding: "8px 16px", background: bg, color, border: "none", borderRadius: 6, cursor: "pointer", fontWeight: 600, fontSize: 14 });

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "16px", fontFamily: "system-ui,sans-serif" }}>
      <DynamicAppManifest
        name={tenant?.name || "Gestion"}
        description={trHors("Gestion artisan — {a}", { a: tenant?.name || "" })}
        startUrl={`/gestion-artisan/${tenantCode}`}
        themeColor={COLOR}
      />
      <style>{`@media(max-width:640px){.gestion-btn-secondary{display:none!important}}`}</style>

      {/* HEADER */}
      <div style={{ background: GRADIENT, borderRadius: 16, padding: "24px 28px", marginBottom: 24, color: "white" }}>
        <div className="gestion-entete" style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <TenantLogo tenantCode={tenantCode} logoUrl={tenant?.logo_url} fallback="🔧" size={48} radius={12} style={{ background: "rgba(255,255,255,0.15)" }} />
          <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tenant?.name || "Artisanat & Services"}</h1>
            <p style={{ margin: 0, opacity: 0.85, fontSize: 14 }}>{tr("Gestion Interne — Artisan")}</p>
          </div>
          <div className="gestion-entete-actions" style={{ display: "flex", gap: 8, marginLeft: "auto", flexShrink: 0 }}>
            <InstallAppButton name={tenant?.name} logoUrl={tenant?.logo_url} themeColor={COLOR} />
            <button onClick={() => goToMoftal(navigate)} title={tr("Retour sur Moftal")} style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", ...btn("rgba(255,255,255,0.2)"), fontSize: 13 }}><MoftalMark /> Moftal</button>
          </div>
        </div>
      </div>

      {/* TABS */}
      <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{ padding: "8px 16px", borderRadius: 8, border: "none", cursor: "pointer", fontWeight: 600, fontSize: 14, background: tab === t.id ? COLOR : COLOR_BG, color: tab === t.id ? "white" : COLOR }}>
            {t.emoji} {tr(t.label)}
          </button>
        ))}
      </div>

      {/* DASHBOARD */}
      {tab === "dashboard" && (
        <div>
          <BoutonRapport base={`/api/artisan-mgmt/${tenantCode}`} etablissement={tenant || undefined} couleur={COLOR} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 14, marginBottom: 24 }}>
            {[
              { label: "Services proposés",   val: dash?.totalServices || 0,          emoji: "⚙️" },
              { label: "Interventions actives",val: dash?.interventionsEnCours || 0,  emoji: "🔧", warn: (dash?.interventionsEnCours||0) > 0 },
              { label: "En cours",             val: dash?.enCours || 0,               emoji: "⚒️" },
              { label: "Terminées aujourd'hui",val: dash?.terminéesAujourdhui || 0,   emoji: "✅" },
              { label: "Clients",              val: dash?.totalClients || 0,          emoji: "👤" },
              { label: "CA ce mois",           val: fmtMoney(dash?.caCeMois || 0),   emoji: "💵" },
            ].map(s => (
              <div key={s.label} style={{ background: s.warn ? "#fff7ed" : COLOR_BG, border: `1px solid ${s.warn ? "#fed7aa" : COLOR_BDR}`, borderRadius: 10, padding: "14px 16px" }}>
                <div style={{ fontSize: 22, marginBottom: 4 }}>{s.emoji}</div>
                <div style={{ fontWeight: 700, fontSize: 20, color: s.warn ? "#ea580c" : COLOR }}>{s.val}</div>
                <div style={{ fontSize: 12, color: "#64748b" }}>{tr(s.label)}</div>
              </div>
            ))}
          </div>
          {(dash?.recentInterventions?.length > 0) && (
            <div style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 16 }}>
              <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>{tr("Dernières interventions")}</h3>
              {dash.recentInterventions.map((i) => {
                const st = STATUT_INT[i.statut] || STATUT_INT.en_attente;
                const pr = PRIORITE[i.priorite] || PRIORITE.normale;
                return (
                  <div key={i.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #f1f5f9", fontSize: 14 }}>
                    <div>
                      <span style={{ fontWeight: 600 }}>{i.titre}</span>
                      {i.client_nom && <span style={{ color: "#64748b" }}> · {i.client_nom}</span>}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <span style={{ color: pr.color, fontSize: 12 }}>{tr(pr.label)}</span>
                      <span style={{ background: st.bg, color: st.color, padding: "2px 8px", borderRadius: 12, fontSize: 12, fontWeight: 600 }}>{tr(st.label)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* INTERVENTIONS */}
      {tab === "interventions" && (
        <div>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{tr("🔧 Interventions")}</h2>
            <button onClick={() => { setShowAddInt(true); if (!services.length) loadServices(); if (!clients.length) loadClients(); }} style={btn(COLOR)}>{tr("+ Nouvelle")}</button>
          </div>
          <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
            {["tous", "en_attente", "confirmee", "en_cours", "terminee", "annulee"].map(s => (
              <button key={s} onClick={() => { setFilterStatut(s); }} style={{ padding: "4px 12px", borderRadius: 16, border: "none", cursor: "pointer", fontSize: 13, background: filterStatut === s ? COLOR : "#f1f5f9", color: filterStatut === s ? "white" : "#374151" }}>
                {s === "tous" ? tr("Toutes") : STATUT_INT[s]?.label || s}
              </button>
            ))}
          </div>
          {showAddInt && (
            <div style={{ background: COLOR_BG, border: `1px solid ${COLOR_BDR}`, borderRadius: 10, padding: 16, marginBottom: 16 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Titre *")}</label><input style={inp} value={intForm.titre} onChange={e => setIntForm(f => ({ ...f, titre: e.target.value }))} placeholder={tr("Ex: Réparation fuite")} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Priorité")}</label>
                  <select style={inp} value={intForm.priorite} onChange={e => setIntForm(f => ({ ...f, priorite: e.target.value }))}>
                    {["urgente", "haute", "normale", "basse"].map(p => <option key={p} value={p}>{libelle(tr, p)}</option>)}
                  </select>
                </div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Client")}</label>
                  <select style={inp} value={intForm.client_id} onChange={e => setIntForm(f => ({ ...f, client_id: e.target.value }))}>
                    <option value="">{tr("Choisir (optionnel)")}</option>
                    {clients.map(c => <option key={c.id} value={c.id}>{c.nom} {c.telephone && `· ${c.telephone}`}</option>)}
                  </select>
                </div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Service")}</label>
                  <select style={inp} value={intForm.service_id} onChange={e => setIntForm(f => ({ ...f, service_id: e.target.value }))}>
                    <option value="">{tr("Choisir (optionnel)")}</option>
                    {services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
                  </select>
                </div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Adresse d'intervention")}</label><input style={inp} value={intForm.adresse} onChange={e => setIntForm(f => ({ ...f, adresse: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Date prévue")}</label><input style={inp} type="date" value={intForm.date_debut} onChange={e => setIntForm(f => ({ ...f, date_debut: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Coût estimé (GNF)")}</label><input style={inp} type="number" value={intForm.cout_estime} onChange={e => setIntForm(f => ({ ...f, cout_estime: e.target.value }))} /></div>
                <div style={{ gridColumn: "1/-1" }}><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Description")}</label><textarea style={{ ...inp, minHeight: 60, resize: "vertical" }} value={intForm.description} onChange={e => setIntForm(f => ({ ...f, description: e.target.value }))} /></div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={saveIntervention} disabled={saving} style={btn(COLOR)}>{saving ? "..." : tr("Créer")}</button>
                <button onClick={() => setShowAddInt(false)} style={btn("#e2e8f0", "#374151")}>{tr("Annuler")}</button>
              </div>
            </div>
          )}
          {interventions.length === 0 && <p style={{ color: "#94a3b8", fontStyle: "italic" }}>{tr("Aucune intervention.")}</p>}
          <ParPage lignes={filtrer(interventions, recherche)}>{int => {
            const st = STATUT_INT[int.statut] || STATUT_INT.en_attente;
            const pr = PRIORITE[int.priorite] || PRIORITE.normale;
            return (
              <div key={int.id} style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14, marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontWeight: 600 }}>{int.titre}</span>
                      <span style={{ color: pr.color, fontSize: 12 }}>{tr(pr.label)}</span>
                    </div>
                    {int.client_nom && <div style={{ fontSize: 13, color: "#64748b" }}>👤 {int.client_nom} {int.client_telephone && `· ${int.client_telephone}`}</div>}
                    {int.service_nom && <div style={{ fontSize: 13, color: "#64748b" }}>⚙️ {int.service_nom}</div>}
                    {int.adresse && <div style={{ fontSize: 13, color: "#64748b" }}>📍 {int.adresse}</div>}
                    <div style={{ fontSize: 12, color: "#94a3b8" }}>{tr("Estimé:")}{" "}{fmtMoney(int.cout_estime)}{" "}{tr("· Réel:")}{" "}{fmtMoney(int.cout_reel)}</div>
                    {int.description && <div style={{ fontSize: 12, color: "#64748b", marginTop: 4, fontStyle: "italic" }}>{int.description}</div>}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end", marginLeft: 12 }}>
                    <span style={{ background: st.bg, color: st.color, padding: "4px 10px", borderRadius: 12, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>{tr(st.label)}</span>
                    <button onClick={() => imprimerRecu({
                      titre: int.statut === "terminee" ? "Facture d'intervention" : "Devis d'intervention", numero: int.id, date: int.date_fin || int.date_debut || int.created_at,
                      etablissement: tenant || {}, couleur: COLOR, client: int.client_nom, clientTelephone: int.client_telephone,
                      details: [...(int.adresse ? [{ label: "Adresse", valeur: int.adresse }] : []), ...(int.service_nom ? [{ label: "Service", valeur: int.service_nom }] : [])],
                      lignes: [{ libelle: int.titre + (int.description ? ` — ${int.description}` : ""), montant: +int.cout_reel || +int.cout_estime || 0 }],
                      total: +int.cout_reel || +int.cout_estime || 0, note: int.notes,
                    })} style={{ fontSize: 11, border: "1px solid #e2e8f0", background: "#f8fafc", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontWeight: 600 }}>🖨 {int.statut === "terminee" ? tr("Facture") : tr("Devis")}</button>
                  </div>
                </div>
                <ActionsFiche url={`${BASE(tenantCode!)}/interventions/${int.id}`} fiche={int} colonnes={["titre", "description", "adresse", "date_debut", "cout_estime", "cout_reel", "priorite", "notes"]} choix={{ priorite: ["urgente", "haute", "normale", "basse"] }} couleur={COLOR} apres={() => { loadInterventions(); loadDash(); }} style={{ marginTop: 10 }} />
                {(int.statut === "en_attente" || int.statut === "confirmee" || int.statut === "en_cours") && (
                  <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                    {int.statut === "en_attente" && <button onClick={() => patchIntervention(int.id, "confirmee")} style={btn("#eff6ff", "#2563eb")}>{tr("Confirmer")}</button>}
                    {(int.statut === "en_attente" || int.statut === "confirmee") && <button onClick={() => patchIntervention(int.id, "en_cours")} style={btn("#f0fdf0", "#1a8f1a")}>{tr("Démarrer")}</button>}
                    {int.statut === "en_cours" && <button onClick={() => terminerIntervention(int.id)} style={btn(COLOR)}>{tr("Terminer ✓")}</button>}
                    <button onClick={() => patchIntervention(int.id, "annulee")} style={btn("#fef2f2", "#dc2626")}>{tr("Annuler")}</button>
                  </div>
                )}
              </div>
            );
          }}</ParPage>
        </div>
      )}

      {/* SERVICES */}
      {tab === "services" && (
        <div>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{tr("⚙️ Services proposés")}</h2>
            <button onClick={() => setShowAddSvc(true)} style={btn(COLOR)}>{tr("+ Ajouter")}</button>
          </div>
          {showAddSvc && (
            <div style={{ background: COLOR_BG, border: `1px solid ${COLOR_BDR}`, borderRadius: 10, padding: 16, marginBottom: 16 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Service *")}</label><input style={inp} value={svcForm.nom} onChange={e => setSvcForm(f => ({ ...f, nom: e.target.value }))} placeholder={tr("Ex: Réparation plomberie")} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Catégorie")}</label>
                  <select style={inp} value={svcForm.categorie} onChange={e => setSvcForm(f => ({ ...f, categorie: e.target.value }))}>
                    {["Plomberie", "Électricité", "Menuiserie", "Maçonnerie", "Peinture", "Soudure", "Climatisation", "Jardinage", "Autre"].map(c => <option key={c} value={c}>{libelle(tr, c)}</option>)}
                  </select>
                </div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Prix de base (GNF)")}</label><input style={inp} type="number" value={svcForm.prix_base} onChange={e => setSvcForm(f => ({ ...f, prix_base: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Zone d'intervention")}</label><input style={inp} value={svcForm.zone_intervention} onChange={e => setSvcForm(f => ({ ...f, zone_intervention: e.target.value }))} placeholder={tr("Ex: Conakry, Matam...")} /></div>
                <div style={{ gridColumn: "1/-1" }}><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Description")}</label><input style={inp} value={svcForm.description} onChange={e => setSvcForm(f => ({ ...f, description: e.target.value }))} /></div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={saveService} disabled={saving} style={btn(COLOR)}>{saving ? "..." : tr("Ajouter")}</button>
                <button onClick={() => setShowAddSvc(false)} style={btn("#e2e8f0", "#374151")}>{tr("Annuler")}</button>
              </div>
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 12 }}>
            {services.length === 0 && <p style={{ color: "#94a3b8", fontStyle: "italic" }}>{tr("Aucun service encore.")}</p>}
            {filtrer(services, recherche).map(s => (
              <div key={s.id} style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14 }}>
                {/* Case photo : la photo apparaît sur le site */}
                <CarreauPhoto tenantCode={tenantCode!} articleId={s.id} imageUrl={s.image_url} couleur={COLOR}
                  onChange={url => setServices(xs => xs.map(x => x.id === s.id ? { ...x, image_url: url } : x))}
                  style={{ float: "left", marginInlineEnd: 12 }} />
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between" }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{s.nom}</div>
                    <div style={{ fontSize: 12, color: COLOR, fontWeight: 600 }}>{s.categorie}</div>
                    {s.zone_intervention && <div style={{ fontSize: 12, color: "#64748b" }}>📍 {s.zone_intervention}</div>}
                    {s.prix_base > 0 && <div style={{ fontSize: 13, marginTop: 4, fontWeight: 700 }}>{tr("À partir de")}{" "}{fmtMoney(s.prix_base)}</div>}
                    {s.description && <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{s.description}</div>}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <ActionsFiche url={`${BASE(tenantCode!)}/services/${s.id}`} fiche={s} colonnes={["nom", "categorie", "prix_base", "zone_intervention", "description"]} choix={{ categorie: ["Plomberie", "Électricité", "Menuiserie", "Maçonnerie", "Peinture", "Soudure", "Climatisation", "Jardinage", "Autre"] }} couleur={COLOR} apres={() => { loadServices(); }} />
                    <button onClick={() => deleteService(s.id)} style={{ background: "none", border: "none", cursor: "pointer", color: "#dc2626", fontSize: 18 }}>🗑</button>
                  </div>
                </div>
                {/* Vidéo et message vocal : montrés sur le site avec la photo */}
                <div style={{ clear: "both", paddingTop: 10 }}>
                  <MediasArticle tenantCode={tenantCode!} articleId={s.id} videoUrl={s.video_url} audioUrl={s.audio_url} couleur={COLOR} taille={56} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CLIENTS */}
      {tab === "clients" && (
        <div>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{tr("👤 Clients")}</h2>
            <button onClick={() => setShowAddCli(true)} style={btn(COLOR)}>{tr("+ Ajouter")}</button>
          </div>
          {showAddCli && (
            <div style={{ background: COLOR_BG, border: `1px solid ${COLOR_BDR}`, borderRadius: 10, padding: 16, marginBottom: 16 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Nom *")}</label><input style={inp} value={cliForm.nom} onChange={e => setCliForm(f => ({ ...f, nom: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Téléphone")}</label><input style={inp} value={cliForm.telephone} onChange={e => setCliForm(f => ({ ...f, telephone: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Adresse")}</label><input style={inp} value={cliForm.adresse} onChange={e => setCliForm(f => ({ ...f, adresse: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Email")}</label><input style={inp} value={cliForm.email} onChange={e => setCliForm(f => ({ ...f, email: e.target.value }))} /></div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={saveClient} disabled={saving} style={btn(COLOR)}>{saving ? "..." : tr("Ajouter")}</button>
                <button onClick={() => setShowAddCli(false)} style={btn("#e2e8f0", "#374151")}>{tr("Annuler")}</button>
              </div>
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 12 }}>
            {clients.length === 0 && <p style={{ color: "#94a3b8", fontStyle: "italic" }}>{tr("Aucun client encore.")}</p>}
            {filtrer(clients, recherche).map(c => (
              <div key={c.id} style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14 }}>
                <div style={{ fontWeight: 600 }}>{c.nom}</div>
                {c.telephone && <div style={{ fontSize: 13, color: "#64748b" }}>📞 {c.telephone}</div>}
                {c.adresse && <div style={{ fontSize: 13, color: "#64748b" }}>📍 {c.adresse}</div>}
                {c.email && <div style={{ fontSize: 13, color: "#64748b" }}>✉️ {c.email}</div>}
                <ActionsFiche url={`${BASE(tenantCode!)}/clients/${c.id}`} fiche={c} colonnes={["nom", "telephone", "adresse", "email"]} couleur={COLOR} apres={() => { loadClients(); loadDash(); }} supprimer="Supprimer ce client ?" style={{ marginTop: 10 }} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ANNONCES */}
      {tab === "announcements" && (
        <div>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{tr("📣 Annonces")}</h2>
            <button onClick={() => setShowAddAnn(true)} style={btn(COLOR)}>{tr("+ Publier")}</button>
          </div>
          {showAddAnn && (
            <div style={{ background: COLOR_BG, border: `1px solid ${COLOR_BDR}`, borderRadius: 10, padding: 16, marginBottom: 16 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Titre *")}</label><input style={inp} value={annForm.titre} onChange={e => setAnnForm(f => ({ ...f, titre: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Contenu *")}</label><textarea style={{ ...inp, minHeight: 80, resize: "vertical" }} value={annForm.contenu} onChange={e => setAnnForm(f => ({ ...f, contenu: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Type")}</label>
                  <select style={inp} value={annForm.type} onChange={e => setAnnForm(f => ({ ...f, type: e.target.value }))}>
                    {["general", "promotion", "fermeture", "evenement"].map(t => <option key={t} value={t}>{libelle(tr, t)}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={saveAnn} disabled={saving} style={btn(COLOR)}>{saving ? "..." : tr("Publier")}</button>
                <button onClick={() => setShowAddAnn(false)} style={btn("#e2e8f0", "#374151")}>{tr("Annuler")}</button>
              </div>
            </div>
          )}
          {announcements.length === 0 && <p style={{ color: "#94a3b8", fontStyle: "italic" }}>{tr("Aucune annonce.")}</p>}
          {filtrer(announcements, recherche).map(a => (
            <div key={a.id} style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14, marginBottom: 10 }}>
              <div style={{ fontWeight: 600 }}>{a.titre}</div>
              <div style={{ fontSize: 13, color: "#64748b", marginTop: 4 }}>{a.contenu}</div>
              <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 6 }}>{libelle(tr, a.type)} · {fmtDate(a.created_at)}</div>
              <ActionsFiche url={`${BASE(tenantCode!)}/announcements/${a.id}`} fiche={a} colonnes={["titre", "contenu", "type"]} choix={{ type: ["general", "promotion", "fermeture", "evenement"] }} couleur={COLOR} apres={() => { loadAnnouncements(); }} supprimer="Supprimer cette annonce ?" style={{ marginTop: 10 }} />
            </div>
          ))}
        </div>
      )}
      {/* ── PARAMÈTRES : identifiant, renseignements, langue, abonnement ── */}
      {tab === "settings" && (
        <div style={{ maxWidth: 640, display: "grid", gap: 16 }}>
          <TenantCodeCard code={tenantCode} />
          <RenseignementsEtablissement base={BASE(tenantCode!)} tenantCode={tenantCode} tenant={tenant} couleur={COLOR} emoji="🔧"
            titre="Renseignements de l'atelier" nomLabel="Nom de l'atelier *" descriptionAide="Vos métiers, vos services…"
            horairesAide="Ex : Lun-Sam 8h-18h" onSaved={setTenant} />
          <ParametreLangue />
          <ParametresEspacePro />
        </div>
      )}
    </div>
  );
}
