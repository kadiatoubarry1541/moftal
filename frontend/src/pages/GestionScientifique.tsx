import RendezVousMoftal from "../components/RendezVousMoftal";
import { trHors, localeDate } from "../i18n/traduction";
import { useState, useEffect } from "react";
import { useTraduction } from "../i18n/traduction";
import AccesRefuseGestion from "../components/AccesRefuseGestion";
import { useParams, useNavigate } from "react-router-dom";
import { config } from "../config/api";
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
import { BoutonRapport } from "../components/RapportMois";
import { cheminConnexion } from "../utils/connexionRetour";
import type { EtablissementGestion } from "../types/pro";
import type { ScienceAnnouncement, ScienceMember, ScienceProject, SciencePublication, TableauScience } from "../types/gestion-scientist";

const BASE = (code: string) => `${config.API_BASE_URL}/scientist-mgmt/${code}`;
const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

type Tab = "dashboard" | "members" | "publications" | "projects" | "announcements" | "settings";
function fmtDate(d: string) { return d ? new Date(d).toLocaleDateString(localeDate()) : "—"; }

const INDIGO = "#4338ca";
const INDIGO_BG = "#eef2ff";
const INDIGO_BORDER = "#c7d2fe";

const STATUT_COLORS: Record<string, { bg: string; color: string; label: string }> = {
  en_cours:  { bg: "#eff6ff", color: "#1d4ed8", label: "En cours" },
  publie:    { bg: "#f0fdf0", color: "#156315", label: "Publié" },
  soumis:    { bg: "#fffbeb", color: "#b45309", label: "Soumis" },
  rejete:    { bg: "#fff1f2", color: "#be123c", label: "Rejeté" },
  termine:   { bg: "#f0fdf0", color: "#156315", label: "Terminé" },
  planifie:  { bg: "#f5f3ff", color: "#7c3aed", label: "Planifié" },
  suspendu:  { bg: "#f8fafc", color: "#475569", label: "Suspendu" },
};

export default function GestionScientifique() {
  const { tr } = useTraduction()
  const [edition, setEdition] = useState<EditionFiche | null>(null);
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const navigate = useNavigate();
  const user = getSessionUser();
  // Seuls le propriétaire de l'établissement et l'admin entrent dans cette
  // gestion (verifyTenant côté serveur) : tous deux gèrent les fiches.
  const peutGerer = !!user;

  const [tab, setTab] = useState<Tab>("dashboard");
  const [tenant, setTenant] = useState<EtablissementGestion | null>(null);
  const [dash, setDash] = useState<TableauScience | null>(null);
  const [members, setMembers] = useState<ScienceMember[]>([]);
  const [publications, setPublications] = useState<SciencePublication[]>([]);
  const [projects, setProjects] = useState<ScienceProject[]>([]);
  const [announcements, setAnnouncements] = useState<ScienceAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [showAddMember, setShowAddMember] = useState(false);
  const [showAddPub, setShowAddPub] = useState(false);
  const [showAddProject, setShowAddProject] = useState(false);
  const [showAddAnn, setShowAddAnn] = useState(false);

  const [mForm, setMForm] = useState({ nom: "", prenom: "", telephone: "", numero_h: "", titre: "Chercheur", domaine: "", institution: "" });
  const [pForm, setPForm] = useState({ auteur_id: "", auteur_nom: "", titre: "", type_pub: "article", domaine: "", statut: "en_cours", date_pub: new Date().toISOString().split("T")[0], resume: "" });
  const [prjForm, setPrjForm] = useState({ titre: "", description: "", responsable: "", statut: "en_cours", date_debut: new Date().toISOString().split("T")[0], date_fin: "", budget: "" });
  const [aForm, setAForm] = useState({ titre: "", contenu: "", type: "general" });

  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  useEffect(() => { if (!user) { navigate(cheminConnexion(), { replace: true }); return; } if (!tenantCode) return; loadAll(); }, [tenantCode]);
  useEffect(() => {
    if (!tenantCode || !tenant) return;
    if (tab === "members") loadMembers();
    else if (tab === "publications") { loadPublications(); loadMembers(); }
    else if (tab === "projects") loadProjects();
    else if (tab === "announcements") loadAnnouncements();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tab]);

  async function loadAll() {
    setLoading(true);
    try {
      const [tRes, dRes] = await Promise.all([fetch(`${BASE(tenantCode!)}/info`, { headers: auth() }), fetch(`${BASE(tenantCode!)}/dashboard`, { headers: auth() })]);
      const tData = await tRes.json();
      if (!tData.success) { setError(trHors(tData.message || "Accès refusé")); setLoading(false); return; }
      setTenant(tData.tenant);
      const dData = await dRes.json();
      if (dData.success) setDash(dData);
    } catch { setError(tr("Erreur de connexion au serveur")); }
    setLoading(false);
  }

  async function loadMembers() { const r = await fetch(`${BASE(tenantCode!)}/members`, { headers: auth() }); const d = await r.json(); if (d.success) setMembers(d.members); }
  async function loadPublications() { const r = await fetch(`${BASE(tenantCode!)}/publications`, { headers: auth() }); const d = await r.json(); if (d.success) setPublications(d.publications); }
  async function loadProjects() { const r = await fetch(`${BASE(tenantCode!)}/projects`, { headers: auth() }); const d = await r.json(); if (d.success) setProjects(d.projects); }
  async function loadAnnouncements() { const r = await fetch(`${BASE(tenantCode!)}/announcements`, { headers: auth() }); const d = await r.json(); if (d.success) setAnnouncements(d.announcements); }

  async function addMember() {
    if (!mForm.nom.trim()) { alert(tr("Remplissez le nom.")); return; } setSaving(true);
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/members`, { method: "POST", headers: auth(), body: JSON.stringify(mForm) }))) { setSaving(false); return; }
    setSaving(false); setShowAddMember(false); setMForm({ nom: "", prenom: "", telephone: "", numero_h: "", titre: "Chercheur", domaine: "", institution: "" });
    loadMembers(); loadAll();
  }
  async function deleteMember(id: number) { if (!confirm(tr("Retirer ce chercheur ?"))) return; if (!(await envoyerGestion(`${BASE(tenantCode!)}/members/${id}`, { method: "DELETE", headers: auth() }))) return; loadMembers(); loadAll(); }

  async function addPublication() {
    if (!pForm.titre.trim()) { alert(tr("Remplissez le titre.")); return; } setSaving(true);
    const sel = members.find((m) => String(m.id) === pForm.auteur_id);
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/publications`, { method: "POST", headers: auth(), body: JSON.stringify({ ...pForm, auteur_nom: sel ? `${sel.nom} ${sel.prenom||""}`.trim() : pForm.auteur_nom }) }))) { setSaving(false); return; }
    setSaving(false); setShowAddPub(false); setPForm({ auteur_id: "", auteur_nom: "", titre: "", type_pub: "article", domaine: "", statut: "en_cours", date_pub: new Date().toISOString().split("T")[0], resume: "" });
    loadPublications(); loadAll();
  }
  async function updatePubStatut(id: number, statut: string) { if (!(await envoyerGestion(`${BASE(tenantCode!)}/publications/${id}/statut`, { method: "PATCH", headers: auth(), body: JSON.stringify({ statut }) }))) return; loadPublications(); loadAll(); }
  async function deletePub(id: number) { if (!confirm(tr("Supprimer cette publication ?"))) return; if (!(await envoyerGestion(`${BASE(tenantCode!)}/publications/${id}`, { method: "DELETE", headers: auth() }))) return; loadPublications(); loadAll(); }

  async function addProject() {
    if (!prjForm.titre.trim()) { alert(tr("Remplissez le titre.")); return; } setSaving(true);
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/projects`, { method: "POST", headers: auth(), body: JSON.stringify(prjForm) }))) { setSaving(false); return; }
    setSaving(false); setShowAddProject(false); setPrjForm({ titre: "", description: "", responsable: "", statut: "en_cours", date_debut: new Date().toISOString().split("T")[0], date_fin: "", budget: "" });
    loadProjects(); loadAll();
  }
  async function updatePrjStatut(id: number, statut: string) { if (!(await envoyerGestion(`${BASE(tenantCode!)}/projects/${id}/statut`, { method: "PATCH", headers: auth(), body: JSON.stringify({ statut }) }))) return; loadProjects(); loadAll(); }
  async function deleteProject(id: number) { if (!confirm(tr("Supprimer ce projet ?"))) return; if (!(await envoyerGestion(`${BASE(tenantCode!)}/projects/${id}`, { method: "DELETE", headers: auth() }))) return; loadProjects(); loadAll(); }

  async function addAnn() {
    if (!aForm.titre.trim() || !aForm.contenu.trim()) { alert(tr("Remplissez le titre et le contenu.")); return; } setSaving(true);
    if (!(await envoyerGestion(`${BASE(tenantCode!)}/announcements`, { method: "POST", headers: auth(), body: JSON.stringify(aForm) }))) { setSaving(false); return; }
    setSaving(false); setShowAddAnn(false); setAForm({ titre: "", contenu: "", type: "general" });
    loadAnnouncements(); loadAll();
  }
  async function deleteAnn(id: number) { if (!confirm(tr("Supprimer cette annonce ?"))) return; if (!(await envoyerGestion(`${BASE(tenantCode!)}/announcements/${id}`, { method: "DELETE", headers: auth() }))) return; loadAnnouncements(); loadAll(); }

  if (loading) return <div style={{ display:"flex", alignItems:"center", justifyContent:"center", height:300 }}><div style={{ width:32, height:32, border:"3px solid #c7d2fe", borderTopColor:INDIGO, borderRadius:"50%", animation:"spin 0.8s linear infinite" }} /><style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style></div>;
  if (error) return <AccesRefuseGestion message={error} couleur={INDIGO} emoji="🔬" />;

  const TABS: { key: Tab; label: string; emoji: string }[] = [
    { key: "dashboard", label: "Tableau de bord", emoji: "📊" },
    { key: "members", label: "Chercheurs", emoji: "🔬" },
    { key: "publications", label: "Publications", emoji: "📄" },
    { key: "projects", label: "Projets", emoji: "🧪" },
    { key: "announcements", label: "Annonces", emoji: "📣" },
    { key: "settings", label: "Paramètres", emoji: "⚙️" },
  ];

  const inp: React.CSSProperties = { width:"100%", border:`1px solid ${INDIGO_BORDER}`, borderRadius:8, padding:"9px 12px", fontSize:13, outline:"none", boxSizing:"border-box" };
  const lbl: React.CSSProperties = { display:"block", fontSize:12, fontWeight:600, color:"#3730a3", marginBottom:4 };
  const btnP: React.CSSProperties = { padding:"10px 20px", background:INDIGO, color:"white", border:"none", borderRadius:8, cursor:"pointer", fontWeight:700, fontSize:13 };
  const btnS: React.CSSProperties = { padding:"9px 18px", background:"white", color:INDIGO, border:`2px solid ${INDIGO}`, borderRadius:8, cursor:"pointer", fontWeight:700, fontSize:13 };

  return (
    <div style={{ maxWidth:960, margin:"0 auto", padding:"0 0 60px" }}>
      <DynamicAppManifest
        name={tenant?.name || "Gestion"}
        description={trHors("Gestion scientifique — {a}", { a: tenant?.name || "" })}
        startUrl={`/gestion-scientifique/${tenantCode}`}
        themeColor={INDIGO}
      />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}} @keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}} @media(max-width:640px){.gestion-btn-secondary{display:none!important}}`}</style>

      <div style={{ background:"linear-gradient(135deg,#3730a3,#4338ca)", padding:"28px 28px 0" }}>
        <div className="gestion-entete" style={{ display:"flex", alignItems:"center", gap:14, marginBottom:20 }}>
          <TenantLogo tenantCode={tenantCode} logoUrl={tenant?.logo_url} fallback="🔬" size={56} radius={12} style={{ background: "rgba(255,255,255,0.15)" }} />
          <div style={{ flex:1, minWidth:0, overflow:"hidden" }}>
            <div style={{ fontWeight:800, color:"white", fontSize:20, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{tenant?.name || "Scientifiques"}</div>
            <div style={{ fontSize:12, color:"rgba(255,255,255,0.75)", marginTop:2 }}>{tr("Scientifiques & Recherche")}</div>
          </div>
          <div className="gestion-entete-actions" style={{ display:"flex", gap:8, flexShrink:0 }}>
            <InstallAppButton name={tenant?.name} logoUrl={tenant?.logo_url} themeColor={INDIGO} />
            <button className="gestion-btn-secondary" onClick={() => navigate(`/scientifique/${tenantCode}`)} style={{ background:"rgba(255,255,255,0.15)", color:"white", border:"1px solid rgba(255,255,255,0.3)", borderRadius:8, padding:"8px 14px", cursor:"pointer", fontWeight:600, fontSize:13 }}>{tr("🌐 Vitrine")}</button>
            <button onClick={() => goToMoftal(navigate)} title={tr("Retour sur Moftal")} style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", background:"rgba(255,255,255,0.15)", color:"white", border:"none", borderRadius:8, padding:"8px 16px", cursor:"pointer", fontWeight:600, fontSize:13 }}><MoftalMark /> Moftal</button>
          </div>
        </div>
        <div style={{ display:"flex", gap:4, overflowX:"auto" }}>
          {TABS.map(t => <button key={t.key} onClick={() => setTab(t.key)} style={{ padding:"10px 18px", background:tab===t.key?"white":"transparent", color:tab===t.key?INDIGO:"rgba(255,255,255,0.8)", border:"none", borderRadius:"8px 8px 0 0", cursor:"pointer", fontWeight:tab===t.key?700:500, fontSize:13, whiteSpace:"nowrap", display:"flex", alignItems:"center", gap:6 }}><span>{t.emoji}</span>{tr(t.label)}</button>)}
        </div>
      </div>

      <div style={{ padding:"24px 28px" }}>

          {tab === "dashboard" && tenantCode && <RendezVousMoftal tenantCode={tenantCode} couleur={INDIGO} />}
        {tab === "dashboard" && dash && (
          <div style={{ display:"flex", flexDirection:"column", gap:20, animation:"fadeIn 0.2s ease" }}>
            <BoutonRapport base={`${config.API_BASE_URL}/scientist-mgmt/${tenantCode}`} etablissement={tenant || undefined} couleur={INDIGO} rapport={false} />

            {/* KPIs */}
            <div style={{ display:"grid", gridTemplateColumns:"repeat(2,1fr) repeat(2,1fr)", gap:14 }}>
              {[
                { label:"Chercheurs",          val:dash.totalMembers,       color:INDIGO,     bg:INDIGO_BG,    icon:"M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" },
                { label:"Publications",        val:dash.totalPublications,  color:"#3730a3",  bg:"#eef2ff",    icon:"M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" },
                { label:"Projets en cours",    val:dash.projetsEnCours,     color:"#6d28d9",  bg:"#f5f3ff",    icon:"M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" },
                { label:"Annonces actives",    val:dash.totalAnnouncements, color:"#312e81",  bg:"#eef2ff",    icon:"M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" },
              ].map((s,i) => (
                <div key={i} style={{ background:"white", borderRadius:12, border:"1px solid #e2e8f0", padding:"16px 18px", borderLeft:`3px solid ${s.color}`, boxShadow:"0 1px 3px rgba(0,0,0,0.05)" }}>
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
                    <span style={{ fontSize:11, fontWeight:600, color:"#64748b", textTransform:"uppercase", letterSpacing:"0.05em" }}>{tr(s.label)}</span>
                    <div style={{ width:30, height:30, borderRadius:8, background:s.bg, display:"flex", alignItems:"center", justifyContent:"center" }}>
                      <svg width="14" height="14" fill="none" stroke={s.color} strokeWidth={1.8} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d={s.icon} /></svg>
                    </div>
                  </div>
                  <div style={{ fontSize:28, fontWeight:800, color:"#0f172a" }}>{s.val ?? 0}</div>
                </div>
              ))}
            </div>

            {/* Banner recherche */}
            <div style={{ background:"linear-gradient(135deg,#312e81,#4338ca)", borderRadius:14, padding:"18px 24px", color:"white", display:"flex", alignItems:"center", justifyContent:"space-between", boxShadow:"0 4px 20px rgba(67,56,202,0.35)" }}>
              <div>
                <div style={{ fontSize:11, fontWeight:600, opacity:0.75, textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:4 }}>{tr("Réseau de recherche")}</div>
                <div style={{ fontSize:26, fontWeight:800 }}>{dash.totalMembers ?? 0}{" "}{tr("chercheurs actifs")}</div>
                <div style={{ fontSize:12, opacity:0.7, marginTop:4 }}>{dash.totalPublications ?? 0}{" "}{tr("publications ·")}{" "}{dash.projetsEnCours ?? 0}{" "}{tr("projets en cours")}</div>
              </div>
              <div style={{ width:52, height:52, borderRadius:"50%", background:"rgba(255,255,255,0.15)", display:"flex", alignItems:"center", justifyContent:"center" }}>
                <svg width="24" height="24" fill="none" stroke="white" strokeWidth={1.8} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" /></svg>
              </div>
            </div>

            {/* Actions rapides */}
            <div style={{ background:"white", borderRadius:12, border:"1px solid #e2e8f0", padding:"16px 20px" }}>
              <div style={{ fontSize:13, fontWeight:700, color:"#0f172a", marginBottom:12 }}>{tr("Actions rapides")}</div>
              <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:8 }}>
                {[
                  { label:"Ajouter chercheur", tab:"members",       emoji:"🔬" },
                  { label:"Publier résultat",  tab:"publications",  emoji:"📄" },
                  { label:"Nouveau projet",    tab:"projects",      emoji:"🧪" },
                  { label:"Annonce",           tab:"announcements", emoji:"📣" },
                ].map(a=>(
                  <button key={a.tab} onClick={()=>setTab(a.tab as Tab)}
                    style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:6, padding:"12px 8px", background:INDIGO_BG, border:`1px solid ${INDIGO_BORDER}`, borderRadius:10, cursor:"pointer" }}
                    onMouseEnter={e=>{(e.currentTarget as HTMLElement).style.background=INDIGO;}}
                    onMouseLeave={e=>{(e.currentTarget as HTMLElement).style.background=INDIGO_BG;}}>
                    <span style={{ fontSize:22 }}>{a.emoji}</span>
                    <span style={{ fontSize:11, fontWeight:600, color:INDIGO }}>{tr(a.label)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Publications récentes */}
            {dash.recentPublications?.length > 0 ? (
              <div style={{ background:"white", borderRadius:12, border:"1px solid #e2e8f0", overflow:"hidden" }}>
                <div style={{ padding:"14px 20px", borderBottom:"1px solid #f1f5f9", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                  <span style={{ fontWeight:700, fontSize:14, color:"#0f172a" }}>{tr("Publications récentes")}</span>
                  <button onClick={()=>setTab("publications")} style={{ fontSize:12, color:INDIGO, background:"none", border:"none", cursor:"pointer", fontWeight:600 }}>{tr("Voir toutes →")}</button>
                </div>
                {dash.recentPublications.map((p) =>{
                  const sc=STATUT_COLORS[p.statut]||STATUT_COLORS.en_cours;
                  return (
                    <div key={p.id} style={{ display:"flex", alignItems:"center", gap:12, padding:"12px 20px", borderBottom:"1px solid #f8fafc" }}>
                      <div style={{ width:38, height:38, borderRadius:8, background:INDIGO_BG, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                        <svg width="16" height="16" fill="none" stroke={INDIGO} strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                      </div>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ fontWeight:600, color:"#0f172a", fontSize:13, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.titre}</div>
                        <div style={{ fontSize:11, color:"#64748b" }}>{p.auteur_nom||"Auteur"} · {fmtDate(p.date_pub)} · {libelle(tr, p.type_pub)}</div>
                      </div>
                      <span style={{ padding:"3px 10px", background:sc.bg, color:sc.color, borderRadius:20, fontSize:11, fontWeight:600, flexShrink:0 }}>{tr(sc.label)}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ textAlign:"center", padding:"40px", color:"#94a3b8" }}>
                <div style={{ fontSize:48 }}>🔬</div>
                <div style={{ fontSize:13, marginTop:8 }}>{tr("Aucune donnée. Commencez par ajouter des chercheurs.")}</div>
              </div>
            )}
          </div>
        )}

        {tab === "members" && (
          <div style={{ animation:"fadeIn 0.2s ease" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
              <h2 style={{ margin:0, fontSize:17, fontWeight:800 }}>{tr("Chercheurs & scientifiques (")}{members.length})</h2>
              <button onClick={() => setShowAddMember(true)} style={btnP}>{tr("+ Ajouter")}</button>
            </div>
            {showAddMember && (
              <div style={{ background:INDIGO_BG, border:`1px solid ${INDIGO_BORDER}`, borderRadius:12, padding:"20px 24px", marginBottom:20 }}>
                <h3 style={{ margin:"0 0 16px", fontSize:15, fontWeight:700, color:"#3730a3" }}>{tr("Nouveau chercheur")}</h3>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
                  <div><label style={lbl}>{tr("Nom *")}</label><input value={mForm.nom} onChange={e => setMForm({...mForm, nom:e.target.value})} placeholder={tr("Nom")} style={inp} /></div>
                  <div><label style={lbl}>{tr("Prénom")}</label><input value={mForm.prenom} onChange={e => setMForm({...mForm, prenom:e.target.value})} placeholder={tr("Prénom")} style={inp} /></div>
                  <div><label style={lbl}>{tr("Téléphone")}</label><input value={mForm.telephone} onChange={e => setMForm({...mForm, telephone:e.target.value})} placeholder="+224..." style={inp} /></div>
                  <div><label style={lbl}>{tr("Numéro H")}</label><input value={mForm.numero_h} onChange={e => setMForm({...mForm, numero_h:e.target.value})} placeholder={tr("Optionnel")} style={inp} /></div>
                  <div><label style={lbl}>{tr("Titre")}</label><select value={mForm.titre} onChange={e => setMForm({...mForm, titre:e.target.value})} style={inp}><option value="Chercheur">{tr("Chercheur")}</option><option value="Docteur">{tr("Docteur")}</option><option value="Professeur">{tr("Professeur")}</option><option value="Ingénieur">{tr("Ingénieur")}</option><option value="Étudiant doctorat">{tr("Étudiant doctorat")}</option></select></div>
                  <div><label style={lbl}>{tr("Domaine")}</label><input value={mForm.domaine} onChange={e => setMForm({...mForm, domaine:e.target.value})} placeholder={tr("Ex: Médecine, Physique...")} style={inp} /></div>
                  <div style={{ gridColumn:"1/-1" }}><label style={lbl}>{tr("Institution")}</label><input value={mForm.institution} onChange={e => setMForm({...mForm, institution:e.target.value})} placeholder={tr("Université, laboratoire...")} style={inp} /></div>
                </div>
                <div style={{ display:"flex", gap:10, marginTop:16 }}>
                  <button onClick={addMember} disabled={saving} style={btnP}>{saving?tr("Enregistrement..."):tr("Enregistrer")}</button>
                  <button onClick={() => setShowAddMember(false)} style={btnS}>{tr("Annuler")}</button>
                </div>
              </div>
            )}
            <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
              {members.length === 0 && <div style={{ textAlign:"center", padding:"40px", color:"#94a3b8" }}>{tr("Aucun chercheur enregistré")}</div>}
              {members.map((m) => (
                <div key={m.id} style={{ background:"white", border:`1px solid ${INDIGO_BORDER}`, borderRadius:10, padding:"14px 18px", display: "flex", flexWrap: "wrap", alignItems:"center", gap:14 }}>
                  <div style={{ width:42, height:42, borderRadius:10, background:INDIGO_BG, display:"flex", alignItems:"center", justifyContent:"center", fontSize:22 }}>🔬</div>
                  <div style={{ flex: "1 1 150px" }}>
                    <div style={{ fontWeight:700, color:"#0f172a", fontSize:14 }}>{m.titre} {m.nom} {m.prenom}</div>
                    <div style={{ fontSize:12, color:"#64748b", marginTop:2 }}>{m.domaine} {m.institution ? `· ${m.institution}` : ""} {m.telephone ? `· ${m.telephone}` : ""}</div>
                  </div>
                  {m.numero_h && <span style={{ fontFamily:"monospace", fontSize:11, background:"#f1f5f9", color:"#64748b", padding:"2px 8px", borderRadius:6 }}>{m.numero_h}</span>}
                  {peutGerer && <button onClick={() => setEdition({ titre: "Modifier", url: `${BASE(tenantCode!)}/members/${m.id}`, item: m, colonnes: ["nom", "prenom", "telephone", "numero_h", "titre", "domaine", "institution"], onSaved: () => { loadMembers(); loadAll(); loadPublications(); loadAll(); } })} style={{ background: "none", border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 12, color: "#475569", marginRight: 6 }}>{tr("✏️ Modifier")}</button>}
                  {peutGerer && <button onClick={() => deleteMember(m.id)} style={{ background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:6, padding:"5px 10px", cursor:"pointer", fontSize:12, fontWeight:600 }}>{tr("Retirer")}</button>}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "publications" && (
          <div style={{ animation:"fadeIn 0.2s ease" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
              <h2 style={{ margin:0, fontSize:17, fontWeight:800 }}>{tr("Publications & travaux (")}{publications.length})</h2>
              <button onClick={() => setShowAddPub(true)} style={btnP}>{tr("+ Nouvelle publication")}</button>
            </div>
            {showAddPub && (
              <div style={{ background:INDIGO_BG, border:`1px solid ${INDIGO_BORDER}`, borderRadius:12, padding:"20px 24px", marginBottom:20 }}>
                <h3 style={{ margin:"0 0 16px", fontSize:15, fontWeight:700, color:"#3730a3" }}>{tr("Nouvelle publication")}</h3>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
                  <div style={{ gridColumn:"1/-1" }}><label style={lbl}>{tr("Titre *")}</label><input value={pForm.titre} onChange={e => setPForm({...pForm, titre:e.target.value})} placeholder={tr("Titre de la publication")} style={inp} /></div>
                  <div><label style={lbl}>{tr("Auteur")}</label><select value={pForm.auteur_id} onChange={e => setPForm({...pForm, auteur_id:e.target.value})} style={inp}><option value="">{tr("— Non précisé —")}</option>{members.map((m) => <option key={m.id} value={m.id}>{m.nom} {m.prenom}</option>)}</select></div>
                  <div><label style={lbl}>{tr("Type")}</label><select value={pForm.type_pub} onChange={e => setPForm({...pForm, type_pub:e.target.value})} style={inp}><option value="article">{tr("Article")}</option><option value="these">{tr("Thèse")}</option><option value="rapport">{tr("Rapport")}</option><option value="brevet">{tr("Brevet")}</option><option value="communication">{tr("Communication")}</option></select></div>
                  <div><label style={lbl}>{tr("Domaine")}</label><input value={pForm.domaine} onChange={e => setPForm({...pForm, domaine:e.target.value})} placeholder={tr("Médecine, Physique...")} style={inp} /></div>
                  <div><label style={lbl}>{tr("Statut")}</label><select value={pForm.statut} onChange={e => setPForm({...pForm, statut:e.target.value})} style={inp}><option value="en_cours">{tr("En cours")}</option><option value="soumis">{tr("Soumis")}</option><option value="publie">{tr("Publié")}</option></select></div>
                  <div><label style={lbl}>{tr("Date")}</label><input type="date" value={pForm.date_pub} onChange={e => setPForm({...pForm, date_pub:e.target.value})} style={inp} /></div>
                  <div style={{ gridColumn:"1/-1" }}><label style={lbl}>{tr("Résumé")}</label><textarea value={pForm.resume} onChange={e => setPForm({...pForm, resume:e.target.value})} rows={3} placeholder={tr("Résumé de la publication...")} style={{...inp, resize:"vertical"}} /></div>
                </div>
                <div style={{ display:"flex", gap:10, marginTop:16 }}>
                  <button onClick={addPublication} disabled={saving} style={btnP}>{saving?tr("Enregistrement..."):tr("Enregistrer")}</button>
                  <button onClick={() => setShowAddPub(false)} style={btnS}>{tr("Annuler")}</button>
                </div>
              </div>
            )}
            <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
              {publications.length === 0 && <div style={{ textAlign:"center", padding:"40px", color:"#94a3b8" }}>{tr("Aucune publication enregistrée")}</div>}
              {publications.map((p) => {
                const sc = STATUT_COLORS[p.statut] || STATUT_COLORS.en_cours;
                return (
                  <div key={p.id} style={{ background:"white", border:`1px solid ${INDIGO_BORDER}`, borderRadius:12, padding:"16px 20px" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent:"space-between", alignItems:"flex-start", marginBottom:6 }}>
                      <div style={{ fontWeight:700, color:"#0f172a", fontSize:15 }}>{p.titre}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap:6 }}>
                        <select value={p.statut} onChange={e => updatePubStatut(p.id, e.target.value)} style={{ padding:"3px 8px", border:`1px solid ${sc.color}33`, borderRadius:8, fontSize:12, color:sc.color, background:sc.bg, fontWeight:600, cursor:"pointer" }}>
                          <option value="en_cours">{tr("En cours")}</option><option value="soumis">{tr("Soumis")}</option><option value="publie">{tr("Publié")}</option><option value="rejete">{tr("Rejeté")}</option>
                        </select>
                        {peutGerer && <button onClick={() => setEdition({ titre: "Modifier", url: `${BASE(tenantCode!)}/publications/${p.id}`, item: p, colonnes: ["auteur_id", "auteur_nom", "titre", "type_pub", "domaine", "statut", "date_pub", "resume"], onSaved: () => { loadPublications(); loadAll(); loadProjects(); loadAll(); } })} style={{ background: "none", border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 12, color: "#475569", marginRight: 6 }}>{tr("✏️ Modifier")}</button>}
                        {peutGerer && <button onClick={() => deletePub(p.id)} style={{ background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:6, padding:"4px 10px", cursor:"pointer", fontSize:12 }}>{tr("Suppr.")}</button>}
                      </div>
                    </div>
                    <div style={{ fontSize:12, color:"#64748b", marginBottom:4 }}>
                      <span style={{ padding:"1px 8px", background:INDIGO_BG, color:INDIGO, borderRadius:12, fontSize:11, fontWeight:600, marginRight:6 }}>{libelle(tr, p.type_pub)}</span>
                      {p.auteur_nom||trHors("Auteur non précisé")} · {fmtDate(p.date_pub)} {p.domaine ? `· ${p.domaine}` : ""}
                    </div>
                    {p.resume && <div style={{ fontSize:13, color:"#374151", lineHeight:1.5, maxHeight:50, overflow:"hidden" }}>{p.resume}</div>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === "projects" && (
          <div style={{ animation:"fadeIn 0.2s ease" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
              <h2 style={{ margin:0, fontSize:17, fontWeight:800 }}>{tr("Projets de recherche (")}{projects.length})</h2>
              <button onClick={() => setShowAddProject(true)} style={btnP}>{tr("+ Nouveau projet")}</button>
            </div>
            {showAddProject && (
              <div style={{ background:INDIGO_BG, border:`1px solid ${INDIGO_BORDER}`, borderRadius:12, padding:"20px 24px", marginBottom:20 }}>
                <h3 style={{ margin:"0 0 16px", fontSize:15, fontWeight:700, color:"#3730a3" }}>{tr("Nouveau projet de recherche")}</h3>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
                  <div style={{ gridColumn:"1/-1" }}><label style={lbl}>{tr("Titre *")}</label><input value={prjForm.titre} onChange={e => setPrjForm({...prjForm, titre:e.target.value})} placeholder={tr("Titre du projet")} style={inp} /></div>
                  <div style={{ gridColumn:"1/-1" }}><label style={lbl}>{tr("Description")}</label><textarea value={prjForm.description} onChange={e => setPrjForm({...prjForm, description:e.target.value})} rows={2} style={{...inp, resize:"vertical"}} /></div>
                  <div><label style={lbl}>{tr("Responsable")}</label><input value={prjForm.responsable} onChange={e => setPrjForm({...prjForm, responsable:e.target.value})} placeholder={tr("Nom du responsable")} style={inp} /></div>
                  <div><label style={lbl}>{tr("Statut")}</label><select value={prjForm.statut} onChange={e => setPrjForm({...prjForm, statut:e.target.value})} style={inp}><option value="planifie">{tr("Planifié")}</option><option value="en_cours">{tr("En cours")}</option><option value="termine">{tr("Terminé")}</option><option value="suspendu">{tr("Suspendu")}</option></select></div>
                  <div><label style={lbl}>{tr("Date début")}</label><input type="date" value={prjForm.date_debut} onChange={e => setPrjForm({...prjForm, date_debut:e.target.value})} style={inp} /></div>
                  <div><label style={lbl}>{tr("Date fin")}</label><input type="date" value={prjForm.date_fin} onChange={e => setPrjForm({...prjForm, date_fin:e.target.value})} style={inp} /></div>
                  <div style={{ gridColumn:"1/-1" }}><label style={lbl}>{tr("Budget (GNF)")}</label><input type="number" value={prjForm.budget} onChange={e => setPrjForm({...prjForm, budget:e.target.value})} placeholder="0" style={inp} /></div>
                </div>
                <div style={{ display:"flex", gap:10, marginTop:16 }}>
                  <button onClick={addProject} disabled={saving} style={btnP}>{saving?tr("Enregistrement..."):tr("Enregistrer")}</button>
                  <button onClick={() => setShowAddProject(false)} style={btnS}>{tr("Annuler")}</button>
                </div>
              </div>
            )}
            <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
              {projects.length === 0 && <div style={{ textAlign:"center", padding:"40px", color:"#94a3b8" }}>{tr("Aucun projet enregistré")}</div>}
              {projects.map((p) => {
                const sc = STATUT_COLORS[p.statut] || STATUT_COLORS.en_cours;
                return (
                  <div key={p.id} style={{ background:"white", border:`1px solid ${INDIGO_BORDER}`, borderRadius:12, padding:"16px 20px" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent:"space-between", marginBottom:6 }}>
                      <div style={{ fontWeight:700, color:"#0f172a", fontSize:15 }}>{p.titre}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap:6 }}>
                        <select value={p.statut} onChange={e => updatePrjStatut(p.id, e.target.value)} style={{ padding:"3px 8px", border:`1px solid ${sc.color}33`, borderRadius:8, fontSize:12, color:sc.color, background:sc.bg, fontWeight:600, cursor:"pointer" }}>
                          <option value="planifie">{tr("Planifié")}</option><option value="en_cours">{tr("En cours")}</option><option value="termine">{tr("Terminé")}</option><option value="suspendu">{tr("Suspendu")}</option>
                        </select>
                        {peutGerer && <button onClick={() => setEdition({ titre: "Modifier", url: `${BASE(tenantCode!)}/projects/${p.id}`, item: p, colonnes: ["titre", "description", "responsable", "statut", "date_debut", "date_fin", "budget"], onSaved: () => { loadProjects(); loadAll(); loadAnnouncements(); loadAll(); } })} style={{ background: "none", border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 12, color: "#475569", marginRight: 6 }}>{tr("✏️ Modifier")}</button>}
                        {peutGerer && <button onClick={() => deleteProject(p.id)} style={{ background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:6, padding:"4px 10px", cursor:"pointer", fontSize:12 }}>{tr("Suppr.")}</button>}
                      </div>
                    </div>
                    {p.description && <div style={{ fontSize:13, color:"#374151", marginBottom:6 }}>{p.description}</div>}
                    <div style={{ fontSize:12, color:"#64748b" }}>{p.responsable ? `👤 ${p.responsable} · ` : ""}📅 {fmtDate(p.date_debut)} {p.date_fin ? `→ ${fmtDate(p.date_fin)}` : ""} {+p.budget > 0 ? `· 💰 ${(+p.budget).toLocaleString("fr-FR")} GNF` : ""}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === "announcements" && (
          <div style={{ animation:"fadeIn 0.2s ease" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
              <h2 style={{ margin:0, fontSize:17, fontWeight:800 }}>{tr("Annonces (")}{announcements.length})</h2>
              <button onClick={() => setShowAddAnn(true)} style={btnP}>{tr("+ Publier")}</button>
            </div>
            {showAddAnn && (
              <div style={{ background:INDIGO_BG, border:`1px solid ${INDIGO_BORDER}`, borderRadius:12, padding:"20px 24px", marginBottom:20 }}>
                <h3 style={{ margin:"0 0 16px", fontSize:15, fontWeight:700, color:"#3730a3" }}>{tr("Nouvelle annonce")}</h3>
                <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
                  <div><label style={lbl}>{tr("Titre *")}</label><input value={aForm.titre} onChange={e => setAForm({...aForm, titre:e.target.value})} style={inp} /></div>
                  <div><label style={lbl}>{tr("Type")}</label><select value={aForm.type} onChange={e => setAForm({...aForm, type:e.target.value})} style={inp}><option value="general">{tr("Général")}</option><option value="appel_projet">{tr("Appel à projets")}</option><option value="conference">{tr("Conférence")}</option><option value="recrutement">{tr("Recrutement")}</option></select></div>
                  <div><label style={lbl}>{tr("Contenu *")}</label><textarea value={aForm.contenu} onChange={e => setAForm({...aForm, contenu:e.target.value})} rows={4} style={{...inp, resize:"vertical"}} /></div>
                </div>
                <div style={{ display:"flex", gap:10, marginTop:16 }}>
                  <button onClick={addAnn} disabled={saving} style={btnP}>{saving?tr("Publication..."):tr("Publier")}</button>
                  <button onClick={() => setShowAddAnn(false)} style={btnS}>{tr("Annuler")}</button>
                </div>
              </div>
            )}
            <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
              {announcements.length === 0 && <div style={{ textAlign:"center", padding:"40px", color:"#94a3b8" }}>{tr("Aucune annonce publiée")}</div>}
              {announcements.map((a) => (
                <div key={a.id} style={{ background:"white", border:`1px solid ${INDIGO_BORDER}`, borderRadius:12, padding:"16px 20px" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent:"space-between", marginBottom:8 }}>
                    <div><div style={{ fontWeight:700, color:"#0f172a", fontSize:15 }}>{a.titre}</div><div style={{ fontSize:11, color:"#94a3b8" }}>{fmtDate(a.created_at)}</div></div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap:8 }}>
                      <span style={{ padding:"2px 10px", background:INDIGO_BG, color:INDIGO, borderRadius:20, fontSize:11, fontWeight:600 }}>{libelle(tr, a.type)}</span>
                      {peutGerer && <button onClick={() => setEdition({ titre: "Modifier", url: `${BASE(tenantCode!)}/announcements/${a.id}`, item: a, colonnes: ["titre", "contenu", "type"], onSaved: loadAnnouncements })} style={{ background:"white", color:"#475569", border:"1px solid #e2e8f0", borderRadius:6, padding:"4px 10px", cursor:"pointer", fontSize:12 }}>✏️ {tr("Modifier")}</button>}
                      {peutGerer && <button onClick={() => deleteAnn(a.id)} style={{ background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:6, padding:"4px 10px", cursor:"pointer", fontSize:12 }}>{tr("Suppr.")}</button>}
                    </div>
                  </div>
                  <div style={{ fontSize:13, color:"#374151", lineHeight:1.6 }}>{a.contenu}</div>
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
          <RenseignementsEtablissement base={BASE(tenantCode!)} tenantCode={tenantCode} tenant={tenant} couleur={INDIGO} emoji="🔬"
            titre="Renseignements du laboratoire" nomLabel="Nom du laboratoire *" descriptionAide="Vos domaines de recherche…"
            horairesAide="Ex : Lun-Ven 8h-17h" onSaved={setTenant} />
          <ParametreLangue />
          <ParametresEspacePro />
        </div>
      )}
      {edition && <ModifierFiche {...edition} couleur={INDIGO} onClose={() => setEdition(null)} />}
    </div>
  );
}
