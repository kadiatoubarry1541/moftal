import { trHors, localeDate } from "../i18n/traduction";
import { useState, useEffect } from "react";
import { useTraduction } from "../i18n/traduction";
import AccesRefuseGestion from "../components/AccesRefuseGestion";
import { useParams, useNavigate } from "react-router-dom";
import { getSessionUser } from "../utils/auth";
import DynamicAppManifest from "../components/DynamicAppManifest";
import { TenantLogo, MoftalMark, TenantCodeCard } from "../components/GestionBrand";
import { libelle } from "../utils/libelles";
import { goToMoftal } from "../utils/goToMoftal";
import ParametreLangue from "../components/ParametreLangue";
import ParametresEspacePro from "../components/ParametresEspacePro";
import RenseignementsEtablissement from "../components/RenseignementsEtablissement";
import InstallAppButton from "../components/InstallAppButton";
import { envoyerGestion } from "../utils/envoyerGestion";
import ModifierFiche, { type EditionFiche } from "../components/ModifierFiche";
import BarreRecherche from "../components/BarreRecherche";
import { filtrer } from "../utils/filtrer";
import { BoutonRapport } from "../components/RapportMois";
import { cheminConnexion } from "../utils/connexionRetour";
import type { EtablissementGestion } from "../types/pro";
import type { OngAnnouncement, OngDonation, OngMember, OngProject, TableauOng } from "../types/gestion-ngo";

const BASE = (code: string) => `/api/ngo-mgmt/${code}`;
const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

type Tab = "dashboard" | "members" | "projects" | "donations" | "announcements" | "settings";

function fmtDate(d: string) { return d ? new Date(d).toLocaleDateString(localeDate()) : "—"; }
function fmtMoney(n: number) { return (Number(n) || 0).toLocaleString("fr-FR") + " GNF"; }

const ROSE = "#e11d48";
const ROSE_BG = "#fff1f2";
const ROSE_BORDER = "#fecdd3";

const STATUT_COLORS: Record<string, { bg: string; color: string; label: string }> = {
  en_cours:  { bg: "#eff6ff", color: "#1d4ed8", label: "En cours" },
  termine:   { bg: "#f0fdf0", color: "#156315", label: "Terminé" },
  suspendu:  { bg: "#fffbeb", color: "#b45309", label: "Suspendu" },
  planifie:  { bg: "#f5f3ff", color: "#7c3aed", label: "Planifié" },
};

export default function GestionNgo() {
  const { tr } = useTraduction()
  const [recherche, setRecherche] = useState("");
  const [edition, setEdition] = useState<EditionFiche | null>(null);
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const navigate = useNavigate();
  const user = getSessionUser();
  // Seuls le propriétaire de l'établissement et l'admin entrent dans cette
  // gestion (verifyTenant côté serveur) : tous deux gèrent les fiches.
  const peutGerer = !!user;

  const [tab, setTab] = useState<Tab>("dashboard");
  useEffect(() => { setRecherche(""); }, [tab]);
  const [tenant, setTenant] = useState<EtablissementGestion | null>(null);
  const [dash, setDash] = useState<TableauOng | null>(null);
  const [members, setMembers] = useState<OngMember[]>([]);
  const [projects, setProjects] = useState<OngProject[]>([]);
  const [donations, setDonations] = useState<OngDonation[]>([]);
  const [announcements, setAnnouncements] = useState<OngAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [showAddMember, setShowAddMember] = useState(false);
  const [showAddProject, setShowAddProject] = useState(false);
  const [showAddDon, setShowAddDon] = useState(false);
  const [showAddAnn, setShowAddAnn] = useState(false);

  const [mForm, setMForm] = useState({ nom: "", prenom: "", telephone: "", numero_h: "", role: "bénévole", competence: "" });
  const [pForm, setPForm] = useState({ titre: "", description: "", statut: "en_cours", date_debut: new Date().toISOString().split("T")[0], date_fin: "", budget: "" });
  const [dForm, setDForm] = useState({ donateur_nom: "", montant: "", type_don: "financier", projet_id: "", projet_titre: "", date_don: new Date().toISOString().split("T")[0] });
  const [aForm, setAForm] = useState({ titre: "", contenu: "", type: "general" });

  useEffect(() => {
    if (!user) { navigate(cheminConnexion(), { replace: true }); return; }
    if (!tenantCode) return;
    loadAll();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tenantCode]);

  useEffect(() => {
    if (!tenantCode || !tenant) return;
    if (tab === "members") loadMembers();
    else if (tab === "projects") loadProjects();
    else if (tab === "donations") { loadDonations(); loadProjects(); }
    else if (tab === "announcements") loadAnnouncements();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tab]);

  async function loadAll() {
    setLoading(true);
    try {
      const [tRes, dRes] = await Promise.all([
        fetch(`${BASE(tenantCode!)}/info`, { headers: auth() }),
        fetch(`${BASE(tenantCode!)}/dashboard`, { headers: auth() })
      ]);
      const tData = await tRes.json();
      if (!tData.success) { setError(trHors(tData.message || "Accès refusé")); setLoading(false); return; }
      setTenant(tData.tenant);
      const dData = await dRes.json();
      if (dData.success) setDash(dData);
    } catch { setError(tr("Erreur de connexion au serveur")); }
    setLoading(false);
  }

  async function loadMembers() {
    const r = await fetch(`${BASE(tenantCode!)}/members`, { headers: auth() });
    const d = await r.json();
    if (d.success) setMembers(d.members);
  }
  async function loadProjects() {
    const r = await fetch(`${BASE(tenantCode!)}/projects`, { headers: auth() });
    const d = await r.json();
    if (d.success) setProjects(d.projects);
  }
  async function loadDonations() {
    const r = await fetch(`${BASE(tenantCode!)}/donations`, { headers: auth() });
    const d = await r.json();
    if (d.success) setDonations(d.donations);
  }
  async function loadAnnouncements() {
    const r = await fetch(`${BASE(tenantCode!)}/announcements`, { headers: auth() });
    const d = await r.json();
    if (d.success) setAnnouncements(d.announcements);
  }

  async function addMember() {
    if (!mForm.nom.trim()) { alert(tr("Remplissez le nom.")); return; }
    setSaving(true);
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/members`, { method: "POST", headers: auth(), body: JSON.stringify(mForm) }))) { setSaving(false); return; }
    setSaving(false); setShowAddMember(false);
    setMForm({ nom: "", prenom: "", telephone: "", numero_h: "", role: "bénévole", competence: "" });
    loadMembers(); loadAll();
  }
  async function deleteMember(id: number) {
    if (!confirm(tr("Retirer ce membre ?"))) return;
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/members/${id}`, { method: "DELETE", headers: auth() }))) { return; }
    loadMembers(); loadAll();
  }

  async function addProject() {
    if (!pForm.titre.trim()) { alert(tr("Remplissez le titre.")); return; }
    setSaving(true);
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/projects`, { method: "POST", headers: auth(), body: JSON.stringify(pForm) }))) { setSaving(false); return; }
    setSaving(false); setShowAddProject(false);
    setPForm({ titre: "", description: "", statut: "en_cours", date_debut: new Date().toISOString().split("T")[0], date_fin: "", budget: "" });
    loadProjects(); loadAll();
  }
  async function updateStatut(id: number, statut: string) {
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/projects/${id}/statut`, { method: "PATCH", headers: auth(), body: JSON.stringify({ statut }) }))) { return; }
    loadProjects(); loadAll();
  }
  async function deleteProject(id: number) {
    if (!confirm(tr("Supprimer ce projet ?"))) return;
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/projects/${id}`, { method: "DELETE", headers: auth() }))) { return; }
    loadProjects(); loadAll();
  }

  async function addDonation() {
    if (!dForm.montant) { alert(tr("Remplissez le montant.")); return; }
    setSaving(true);
    const sel = projects.find((p) => String(p.id) === dForm.projet_id);
    const payload = { ...dForm, projet_titre: sel ? sel.titre : dForm.projet_titre };
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/donations`, { method: "POST", headers: auth(), body: JSON.stringify(payload) }))) { setSaving(false); return; }
    setSaving(false); setShowAddDon(false);
    setDForm({ donateur_nom: "", montant: "", type_don: "financier", projet_id: "", projet_titre: "", date_don: new Date().toISOString().split("T")[0] });
    loadDonations(); loadAll();
  }
  async function deleteDonation(id: number) {
    if (!confirm(tr("Supprimer ce don ?"))) return;
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/donations/${id}`, { method: "DELETE", headers: auth() }))) { return; }
    loadDonations(); loadAll();
  }

  async function addAnn() {
    if (!aForm.titre.trim() || !aForm.contenu.trim()) { alert(tr("Remplissez le titre et le contenu.")); return; }
    setSaving(true);
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/announcements`, { method: "POST", headers: auth(), body: JSON.stringify(aForm) }))) { setSaving(false); return; }
    setSaving(false); setShowAddAnn(false);
    setAForm({ titre: "", contenu: "", type: "general" });
    loadAnnouncements(); loadAll();
  }
  async function deleteAnn(id: number) {
    if (!confirm(tr("Supprimer cette annonce ?"))) return;
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/announcements/${id}`, { method: "DELETE", headers: auth() }))) { return; }
    loadAnnouncements(); loadAll();
  }

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 300 }}>
      <div style={{ width: 32, height: 32, border: "3px solid #fecdd3", borderTopColor: ROSE, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  if (error) return <AccesRefuseGestion message={error} couleur={ROSE} emoji="🤝" />;

  const TABS: { key: Tab; label: string; emoji: string }[] = [
    { key: "dashboard",     label: "Tableau de bord", emoji: "📊" },
    { key: "members",       label: "Bénévoles",        emoji: "🤝" },
    { key: "projects",      label: "Projets",          emoji: "📋" },
    { key: "donations",     label: "Collectes",        emoji: "💰" },
    { key: "announcements", label: "Annonces",         emoji: "📣" },
    { key: "settings", label: "Paramètres", emoji: "⚙️" },
  ];

  const inputStyle: React.CSSProperties = { width: "100%", border: "1px solid #fecdd3", borderRadius: 8, padding: "9px 12px", fontSize: 13, outline: "none", boxSizing: "border-box" };
  const labelStyle: React.CSSProperties = { display: "block", fontSize: 12, fontWeight: 600, color: "#9f1239", marginBottom: 4 };
  const btnPrimary: React.CSSProperties = { padding: "10px 20px", background: ROSE, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 700, fontSize: 13 };
  const btnSecondary: React.CSSProperties = { padding: "9px 18px", background: "white", color: ROSE, border: `2px solid ${ROSE}`, borderRadius: 8, cursor: "pointer", fontWeight: 700, fontSize: 13 };

  return (
    <div style={{ maxWidth: 960, margin: "0 auto", padding: "0 0 60px" }}>
      <DynamicAppManifest
        name={tenant?.name || "Gestion"}
        description={trHors("Gestion ONG — {a}", { a: tenant?.name || "" })}
        startUrl={`/gestion-ngo/${tenantCode}`}
        themeColor={ROSE}
      />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}} @keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}} @media(max-width:640px){.gestion-btn-secondary{display:none!important}}`}</style>

      {/* ── Header ── */}
      <div style={{ background: "linear-gradient(135deg,#be123c,#e11d48)", padding: "28px 28px 0" }}>
        <div className="gestion-entete" style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 20 }}>
          <TenantLogo tenantCode={tenantCode} logoUrl={tenant?.logo_url} fallback="🤝" size={56} radius={12} style={{ background: "rgba(255,255,255,0.15)" }} />
          <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
            <div style={{ fontWeight: 800, color: "white", fontSize: 20, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tenant?.name || "ONG & Associations"}</div>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)", marginTop: 2 }}>{tr("ONG & Associations")}</div>
          </div>
          <div className="gestion-entete-actions" style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            <InstallAppButton name={tenant?.name} logoUrl={tenant?.logo_url} themeColor={ROSE} />
            <button className="gestion-btn-secondary" onClick={() => navigate(`/ngo/${tenantCode}`)} style={{ background: "rgba(255,255,255,0.15)", color: "white", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 8, padding: "8px 14px", cursor: "pointer", fontWeight: 600, fontSize: 13 }}>{tr("🌐 Vitrine")}</button>
            <button onClick={() => goToMoftal(navigate)} title={tr("Retour sur Moftal")} style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", background: "rgba(255,255,255,0.15)", color: "white", border: "none", borderRadius: 8, padding: "8px 16px", cursor: "pointer", fontWeight: 600, fontSize: 13 }}><MoftalMark /> Moftal</button>
          </div>
        </div>
        <div style={{ display: "flex", gap: 4, overflowX: "auto" }}>
          {TABS.map(t => (
            <button key={t.key} onClick={() => setTab(t.key)} style={{ padding: "10px 18px", background: tab === t.key ? "white" : "transparent", color: tab === t.key ? ROSE : "rgba(255,255,255,0.8)", border: "none", borderRadius: "8px 8px 0 0", cursor: "pointer", fontWeight: tab === t.key ? 700 : 500, fontSize: 13, whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 6 }}>
              <span>{t.emoji}</span> {tr(t.label)}
            </button>
          ))}
        </div>
      </div>

      <div style={{ padding: "24px 28px" }}>

        {/* ── DASHBOARD ── */}
        {tab === "dashboard" && dash && (
          <div style={{ display: "flex", flexDirection: "column", gap: 20, animation: "fadeIn 0.2s ease" }}>
            <BoutonRapport base={`/api/ngo-mgmt/${tenantCode}`} etablissement={tenant || undefined} couleur={ROSE} />

            {/* KPIs */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 14 }}>
              {[
                { label: "Bénévoles actifs",   val: dash.totalMembers,       color: ROSE,      bg: ROSE_BG,   icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" },
                { label: "Projets en cours",   val: dash.projetsEnCours,     color: "#be123c", bg: "#ffe4e6",  icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" },
                { label: "Annonces actives",   val: dash.totalAnnouncements, color: "#9f1239", bg: "#fff1f2",  icon: "M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" },
              ].map((s, i) => (
                <div key={i} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "16px 18px", borderLeft: `3px solid ${s.color}`, boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em" }}>{tr(s.label)}</span>
                    <div style={{ width: 30, height: 30, borderRadius: 8, background: s.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <svg width="14" height="14" fill="none" stroke={s.color} strokeWidth={1.8} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d={s.icon} /></svg>
                    </div>
                  </div>
                  <div style={{ fontSize: 28, fontWeight: 800, color: "#0f172a" }}>{s.val ?? 0}</div>
                </div>
              ))}
            </div>

            {/* Dons gradient */}
            <div style={{ background: "linear-gradient(135deg,#9f1239,#e11d48)", borderRadius: 14, padding: "20px 24px", color: "white", display: "flex", alignItems: "center", justifyContent: "space-between", boxShadow: "0 4px 20px rgba(225,29,72,0.3)" }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.75, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{tr("Collectes ce mois")}</div>
                <div style={{ fontSize: 30, fontWeight: 800 }}>{fmtMoney(dash.donsMois)}</div>
                <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>{tr("Dons & financements reçus")}</div>
              </div>
              <div style={{ width: 56, height: 56, borderRadius: "50%", background: "rgba(255,255,255,0.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <svg width="26" height="26" fill="none" stroke="white" strokeWidth={1.8} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" /></svg>
              </div>
            </div>

            {/* Actions rapides */}
            <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "16px 20px" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 12 }}>{tr("Actions rapides")}</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8 }}>
                {[
                  { label: "Ajouter bénévole", tab: "members",       emoji: "🤝" },
                  { label: "Nouveau projet",   tab: "projects",      emoji: "📋" },
                  { label: "Enregistrer don",  tab: "donations",     emoji: "💰" },
                  { label: "Annonce",          tab: "announcements", emoji: "📣" },
                ].map(a => (
                  <button key={a.tab} onClick={() => setTab(a.tab as Tab)}
                    style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "12px 8px", background: ROSE_BG, border: `1px solid ${ROSE_BORDER}`, borderRadius: 10, cursor: "pointer" }}
                    onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = ROSE; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = ROSE_BG; }}>
                    <span style={{ fontSize: 22 }}>{a.emoji}</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: ROSE }}>{tr(a.label)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Projets récents */}
            {dash.recentProjects?.length > 0 ? (
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden" }}>
                <div style={{ padding: "14px 20px", borderBottom: "1px solid #f1f5f9", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontWeight: 700, fontSize: 14, color: "#0f172a" }}>{tr("Projets récents")}</span>
                  <button onClick={() => setTab("projects")} style={{ fontSize: 12, color: ROSE, background: "none", border: "none", cursor: "pointer", fontWeight: 600 }}>{tr("Voir tous →")}</button>
                </div>
                {dash.recentProjects.map((p) => {
                  const sc = STATUT_COLORS[p.statut] || STATUT_COLORS.en_cours;
                  return (
                    <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 20px", borderBottom: "1px solid #f8fafc" }}>
                      <div style={{ width: 38, height: 38, borderRadius: 8, background: ROSE_BG, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <svg width="16" height="16" fill="none" stroke={ROSE} strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, color: "#0f172a", fontSize: 13 }}>{p.titre}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{tr("Début :")}{" "}{fmtDate(p.date_debut)}{+p.budget > 0 ? ` ${trHors("· Budget : {a}", { a: fmtMoney(+p.budget) })}` : ""}</div>
                      </div>
                      <span style={{ padding: "3px 10px", background: sc.bg, color: sc.color, borderRadius: 20, fontSize: 11, fontWeight: 600, flexShrink: 0 }}>{tr(sc.label)}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8" }}>
                <div style={{ fontSize: 48, marginBottom: 12 }}>🤝</div>
                <div style={{ fontSize: 13 }}>{tr("Aucune donnée. Commencez par ajouter des bénévoles et des projets.")}</div>
              </div>
            )}
          </div>
        )}

        {/* ── BÉNÉVOLES ── */}
        {tab === "members" && (
          <div style={{ animation: "fadeIn 0.2s ease" }}>
            <BarreRecherche valeur={recherche} onChange={setRecherche} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#0f172a" }}>{tr("Bénévoles & membres (")}{members.length})</h2>
              <button onClick={() => setShowAddMember(true)} style={btnPrimary}>{tr("+ Ajouter")}</button>
            </div>
            {showAddMember && (
              <div style={{ background: ROSE_BG, border: `1px solid ${ROSE_BORDER}`, borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 700, color: "#9f1239" }}>{tr("Nouveau membre")}</h3>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Nom *")}</label><input value={mForm.nom} onChange={e => setMForm({...mForm, nom: e.target.value})} placeholder={tr("Nom")} style={inputStyle} /></div>
                  <div><label style={labelStyle}>{tr("Prénom")}</label><input value={mForm.prenom} onChange={e => setMForm({...mForm, prenom: e.target.value})} placeholder={tr("Prénom")} style={inputStyle} /></div>
                  <div><label style={labelStyle}>{tr("Téléphone")}</label><input value={mForm.telephone} onChange={e => setMForm({...mForm, telephone: e.target.value})} placeholder="+224..." style={inputStyle} /></div>
                  <div><label style={labelStyle}>{tr("Numéro H")}</label><input value={mForm.numero_h} onChange={e => setMForm({...mForm, numero_h: e.target.value})} placeholder={tr("Optionnel")} style={inputStyle} /></div>
                  <div>
                    <label style={labelStyle}>{tr("Rôle")}</label>
                    <select value={mForm.role} onChange={e => setMForm({...mForm, role: e.target.value})} style={inputStyle}>
                      <option value="bénévole">{tr("Bénévole")}</option><option value="coordinateur">{tr("Coordinateur")}</option><option value="trésorier">{tr("Trésorier")}</option><option value="responsable">{tr("Responsable de projet")}</option><option value="partenaire">{tr("Partenaire")}</option>
                    </select>
                  </div>
                  <div><label style={labelStyle}>{tr("Compétence")}</label><input value={mForm.competence} onChange={e => setMForm({...mForm, competence: e.target.value})} placeholder={tr("Ex : médecine, comptabilité...")} style={inputStyle} /></div>
                </div>
                <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
                  <button onClick={addMember} disabled={saving} style={btnPrimary}>{saving ? tr("Enregistrement...") : tr("Enregistrer")}</button>
                  <button onClick={() => setShowAddMember(false)} style={btnSecondary}>{tr("Annuler")}</button>
                </div>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {members.length === 0 && <div style={{ textAlign: "center", padding: "40px", color: "#94a3b8" }}>{tr("Aucun membre enregistré")}</div>}
              {filtrer(members, recherche).map((m) => (
                <div key={m.id} style={{ background: "white", border: `1px solid ${ROSE_BORDER}`, borderRadius: 10, padding: "14px 18px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14 }}>
                  <div style={{ width: 42, height: 42, borderRadius: 10, background: ROSE_BG, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22 }}>🤝</div>
                  <div style={{ flex: "1 1 150px" }}>
                    <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{m.nom} {m.prenom}</div>
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                      <span style={{ padding: "1px 8px", background: ROSE_BG, color: ROSE, borderRadius: 12, fontSize: 11, fontWeight: 600, marginRight: 6 }}>{libelle(tr, m.role)}</span>
                      {m.competence} {m.telephone ? `· ${m.telephone}` : ""}
                    </div>
                  </div>
                  {m.numero_h && <span style={{ fontFamily: "monospace", fontSize: 11, background: "#f1f5f9", color: "#64748b", padding: "2px 8px", borderRadius: 6 }}>{m.numero_h}</span>}
                  {peutGerer && <button onClick={() => setEdition({ titre: "Modifier", url: `${BASE(tenantCode!)}/members/${m.id}`, item: m, colonnes: ["nom", "prenom", "telephone", "numero_h", "role", "competence"], onSaved: () => { loadMembers(); loadAll(); } })} style={{ background: "none", border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 12, color: "#475569", marginRight: 6 }}>{tr("✏️ Modifier")}</button>}
                  {peutGerer && <button onClick={() => deleteMember(m.id)} style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 6, padding: "5px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Retirer")}</button>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── PROJETS ── */}
        {tab === "projects" && (
          <div style={{ animation: "fadeIn 0.2s ease" }}>
            <BarreRecherche valeur={recherche} onChange={setRecherche} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#0f172a" }}>{tr("Projets solidaires (")}{projects.length})</h2>
              <button onClick={() => setShowAddProject(true)} style={btnPrimary}>{tr("+ Nouveau projet")}</button>
            </div>
            {showAddProject && (
              <div style={{ background: ROSE_BG, border: `1px solid ${ROSE_BORDER}`, borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 700, color: "#9f1239" }}>{tr("Nouveau projet")}</h3>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div style={{ gridColumn: "1/-1" }}><label style={labelStyle}>{tr("Titre *")}</label><input value={pForm.titre} onChange={e => setPForm({...pForm, titre: e.target.value})} placeholder={tr("Titre du projet")} style={inputStyle} /></div>
                  <div style={{ gridColumn: "1/-1" }}><label style={labelStyle}>{tr("Description")}</label><textarea value={pForm.description} onChange={e => setPForm({...pForm, description: e.target.value})} rows={2} placeholder={tr("Description du projet...")} style={{...inputStyle, resize: "vertical"}} /></div>
                  <div>
                    <label style={labelStyle}>{tr("Statut")}</label>
                    <select value={pForm.statut} onChange={e => setPForm({...pForm, statut: e.target.value})} style={inputStyle}>
                      <option value="planifie">{tr("Planifié")}</option><option value="en_cours">{tr("En cours")}</option><option value="termine">{tr("Terminé")}</option><option value="suspendu">{tr("Suspendu")}</option>
                    </select>
                  </div>
                  <div><label style={labelStyle}>{tr("Budget (GNF)")}</label><input type="number" value={pForm.budget} onChange={e => setPForm({...pForm, budget: e.target.value})} placeholder="0" style={inputStyle} /></div>
                  <div><label style={labelStyle}>{tr("Date début")}</label><input type="date" value={pForm.date_debut} onChange={e => setPForm({...pForm, date_debut: e.target.value})} style={inputStyle} /></div>
                  <div><label style={labelStyle}>{tr("Date fin")}</label><input type="date" value={pForm.date_fin} onChange={e => setPForm({...pForm, date_fin: e.target.value})} style={inputStyle} /></div>
                </div>
                <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
                  <button onClick={addProject} disabled={saving} style={btnPrimary}>{saving ? tr("Enregistrement...") : tr("Enregistrer")}</button>
                  <button onClick={() => setShowAddProject(false)} style={btnSecondary}>{tr("Annuler")}</button>
                </div>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {projects.length === 0 && <div style={{ textAlign: "center", padding: "40px", color: "#94a3b8" }}>{tr("Aucun projet enregistré")}</div>}
              {filtrer(projects, recherche).map((p) => {
                const sc = STATUT_COLORS[p.statut] || STATUT_COLORS.en_cours;
                return (
                  <div key={p.id} style={{ background: "white", border: `1px solid ${ROSE_BORDER}`, borderRadius: 12, padding: "16px 20px" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                      <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 15 }}>{p.titre}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                        <select value={p.statut} onChange={e => updateStatut(p.id, e.target.value)} style={{ padding: "3px 8px", border: `1px solid ${sc.color}33`, borderRadius: 8, fontSize: 12, color: sc.color, background: sc.bg, fontWeight: 600, cursor: "pointer" }}>
                          <option value="planifie">{tr("Planifié")}</option><option value="en_cours">{tr("En cours")}</option><option value="termine">{tr("Terminé")}</option><option value="suspendu">{tr("Suspendu")}</option>
                        </select>
                        {peutGerer && <button onClick={() => setEdition({ titre: "Modifier", url: `${BASE(tenantCode!)}/projects/${p.id}`, item: p, colonnes: ["titre", "description", "statut", "date_debut", "date_fin", "budget"], onSaved: () => { loadProjects(); loadAll(); } })} style={{ background: "none", border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 12, color: "#475569", marginRight: 6 }}>{tr("✏️ Modifier")}</button>}
                        {peutGerer && <button onClick={() => deleteProject(p.id)} style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 12 }}>{tr("Suppr.")}</button>}
                      </div>
                    </div>
                    {p.description && <div style={{ fontSize: 13, color: "#374151", marginBottom: 8 }}>{p.description}</div>}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", fontSize: 12, color: "#64748b" }}>
                      <span>{tr("📅 Début :")}{" "}{fmtDate(p.date_debut)}</span>
                      {p.date_fin && <span>{tr("🏁 Fin :")}{" "}{fmtDate(p.date_fin)}</span>}
                      {+p.budget > 0 && <span>{tr("💰 Budget :")}{" "}{fmtMoney(+p.budget)}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── COLLECTES / DONS ── */}
        {tab === "donations" && (
          <div style={{ animation: "fadeIn 0.2s ease" }}>
            <BarreRecherche valeur={recherche} onChange={setRecherche} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#0f172a" }}>{tr("Collectes & dons (")}{donations.length})</h2>
              <button onClick={() => setShowAddDon(true)} style={btnPrimary}>{tr("+ Enregistrer un don")}</button>
            </div>
            {showAddDon && (
              <div style={{ background: ROSE_BG, border: `1px solid ${ROSE_BORDER}`, borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 700, color: "#9f1239" }}>{tr("Nouveau don")}</h3>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Donateur")}</label><input value={dForm.donateur_nom} onChange={e => setDForm({...dForm, donateur_nom: e.target.value})} placeholder={tr("Nom ou Anonyme")} style={inputStyle} /></div>
                  <div><label style={labelStyle}>{tr("Montant (GNF) *")}</label><input type="number" value={dForm.montant} onChange={e => setDForm({...dForm, montant: e.target.value})} placeholder="0" style={inputStyle} /></div>
                  <div>
                    <label style={labelStyle}>{tr("Type de don")}</label>
                    <select value={dForm.type_don} onChange={e => setDForm({...dForm, type_don: e.target.value})} style={inputStyle}>
                      <option value="financier">{tr("Financier")}</option><option value="materiel">{tr("Matériel")}</option><option value="alimentaire">{tr("Alimentaire")}</option><option value="medical">{tr("Médical")}</option><option value="autre">{tr("Autre")}</option>
                    </select>
                  </div>
                  <div><label style={labelStyle}>{tr("Date")}</label><input type="date" value={dForm.date_don} onChange={e => setDForm({...dForm, date_don: e.target.value})} style={inputStyle} /></div>
                  <div style={{ gridColumn: "1/-1" }}>
                    <label style={labelStyle}>{tr("Projet concerné")}</label>
                    <select value={dForm.projet_id} onChange={e => setDForm({...dForm, projet_id: e.target.value})} style={inputStyle}>
                      <option value="">{tr("— Aucun projet spécifique —")}</option>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.titre}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
                  <button onClick={addDonation} disabled={saving} style={btnPrimary}>{saving ? tr("Enregistrement...") : tr("Enregistrer")}</button>
                  <button onClick={() => setShowAddDon(false)} style={btnSecondary}>{tr("Annuler")}</button>
                </div>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {donations.length === 0 && <div style={{ textAlign: "center", padding: "40px", color: "#94a3b8" }}>{tr("Aucun don enregistré")}</div>}
              {filtrer(donations, recherche).map((d) => (
                <div key={d.id} style={{ background: "white", border: `1px solid ${ROSE_BORDER}`, borderRadius: 10, padding: "14px 18px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14 }}>
                  <div style={{ width: 42, height: 42, borderRadius: 10, background: ROSE_BG, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22 }}>💰</div>
                  <div style={{ flex: "1 1 150px" }}>
                    <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 15 }}>{fmtMoney(+d.montant)}</div>
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                      {d.donateur_nom || "Anonyme"} · {fmtDate(d.date_don)} {d.projet_titre ? `· ${d.projet_titre}` : ""}
                    </div>
                  </div>
                  <span style={{ padding: "2px 10px", background: ROSE_BG, color: ROSE, borderRadius: 20, fontSize: 11, fontWeight: 600 }}>{libelle(tr, d.type_don)}</span>
                  {peutGerer && <button onClick={() => setEdition({ titre: "Modifier", url: `${BASE(tenantCode!)}/donations/${d.id}`, item: d, colonnes: ["donateur_nom", "montant", "type_don", "projet_id", "projet_titre", "date_don"], onSaved: () => { loadDonations(); loadAll(); } })} style={{ background: "none", border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 12, color: "#475569", marginRight: 6 }}>{tr("✏️ Modifier")}</button>}
                  {peutGerer && <button onClick={() => deleteDonation(d.id)} style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 6, padding: "5px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Suppr.")}</button>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── ANNONCES ── */}
        {tab === "announcements" && (
          <div style={{ animation: "fadeIn 0.2s ease" }}>
            <BarreRecherche valeur={recherche} onChange={setRecherche} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#0f172a" }}>{tr("Annonces (")}{announcements.length})</h2>
              <button onClick={() => setShowAddAnn(true)} style={btnPrimary}>{tr("+ Publier")}</button>
            </div>
            {showAddAnn && (
              <div style={{ background: ROSE_BG, border: `1px solid ${ROSE_BORDER}`, borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 700, color: "#9f1239" }}>{tr("Nouvelle annonce")}</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Titre *")}</label><input value={aForm.titre} onChange={e => setAForm({...aForm, titre: e.target.value})} placeholder={tr("Titre de l'annonce")} style={inputStyle} /></div>
                  <div>
                    <label style={labelStyle}>{tr("Type")}</label>
                    <select value={aForm.type} onChange={e => setAForm({...aForm, type: e.target.value})} style={inputStyle}>
                      <option value="general">{tr("Général")}</option><option value="appel_don">{tr("Appel aux dons")}</option><option value="evenement">{tr("Événement")}</option><option value="urgent">{tr("Urgent")}</option><option value="recrutement">{tr("Recrutement bénévoles")}</option>
                    </select>
                  </div>
                  <div><label style={labelStyle}>{tr("Contenu *")}</label><textarea value={aForm.contenu} onChange={e => setAForm({...aForm, contenu: e.target.value})} rows={4} placeholder={tr("Contenu de l'annonce...")} style={{...inputStyle, resize: "vertical"}} /></div>
                </div>
                <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
                  <button onClick={addAnn} disabled={saving} style={btnPrimary}>{saving ? tr("Publication...") : tr("Publier")}</button>
                  <button onClick={() => setShowAddAnn(false)} style={btnSecondary}>{tr("Annuler")}</button>
                </div>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {announcements.length === 0 && <div style={{ textAlign: "center", padding: "40px", color: "#94a3b8" }}>{tr("Aucune annonce publiée")}</div>}
              {filtrer(announcements, recherche).map((a) => (
                <div key={a.id} style={{ background: "white", border: `1px solid ${ROSE_BORDER}`, borderRadius: 12, padding: "16px 20px" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 15 }}>{a.titre}</div>
                      <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>{fmtDate(a.created_at)}</div>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                      <span style={{ padding: "2px 10px", background: ROSE_BG, color: ROSE, borderRadius: 20, fontSize: 11, fontWeight: 600 }}>{libelle(tr, a.type)}</span>
                      {peutGerer && <button onClick={() => setEdition({ titre: "Modifier", url: `${BASE(tenantCode!)}/announcements/${a.id}`, item: a, colonnes: ["titre", "contenu", "type"], onSaved: () => { loadAnnouncements(); loadAll(); } })} style={{ background: "none", border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 12, color: "#475569", marginRight: 6 }}>{tr("✏️ Modifier")}</button>}
                      {peutGerer && <button onClick={() => deleteAnn(a.id)} style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Suppr.")}</button>}
                    </div>
                  </div>
                  <div style={{ fontSize: 13, color: "#374151", lineHeight: 1.6 }}>{a.contenu}</div>
                </div>
              ))}
            </div>
          </div>
        )}

      </div>
      {/* ── PARAMÈTRES : identifiant, renseignements, langue, abonnement ── */}
      {tab === "settings" && (
        <div style={{ animation: "fadeIn 0.2s ease", maxWidth: 640, display: "grid", gap: 16, padding: "0 16px", boxSizing: "border-box" }}>
          <TenantCodeCard code={tenantCode} />
          <RenseignementsEtablissement base={BASE(tenantCode!)} tenantCode={tenantCode} tenant={tenant} couleur={ROSE} emoji="🤝"
            titre="Renseignements de l'organisation" nomLabel="Nom de l'organisation *" descriptionAide="Votre mission, vos actions…"
            horairesAide="Ex : Lun-Ven 8h-17h" onSaved={setTenant} />
          <ParametreLangue />
          <ParametresEspacePro />
        </div>
      )}
      {edition && <ModifierFiche {...edition} couleur={ROSE} onClose={() => setEdition(null)} />}
    </div>
  );
}
