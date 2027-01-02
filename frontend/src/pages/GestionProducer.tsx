import VenteMoftal, { estVenteMoftal } from "../components/VenteMoftal";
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
import type { ProductionAnnouncement, ProductionLot, ProductionOrder, ProductionProduct, ProductionStaff, TableauProduction } from "../types/gestion-producer";
import { ParPage } from "../components/ParPage";

const BASE = (code: string) => `/api/producer-mgmt/${code}`;
const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

type Tab = "dashboard" | "products" | "lots" | "orders" | "staff" | "announcements" | "settings";
function fmtDate(d: string) { return d ? new Date(d).toLocaleDateString(localeDate()) : "—"; }
function fmtMoney(n: number) { return (Number(n) || 0).toLocaleString("fr-FR") + " GNF"; }

const COLOR     = "#7c3aed";
const COLOR_BG  = "#f5f3ff";
const COLOR_BDR = "#ddd6fe";
const GRADIENT  = "linear-gradient(135deg,#7c3aed,#8b5cf6)";

const STATUT_LOT: Record<string, { bg: string; color: string; label: string }> = {
  en_cours:   { bg: "#fffbeb", color: "#b45309",  label: "En cours" },
  termine:    { bg: "#f0fdf0", color: "#156315",  label: "Terminé" },
  annule:     { bg: "#fef2f2", color: "#dc2626",  label: "Annulé" },
  en_attente: { bg: "#f5f3ff", color: "#7c3aed",  label: "En attente" },
};
const STATUT_ORDER: Record<string, { bg: string; color: string; label: string }> = {
  en_attente:    { bg: "#fffbeb", color: "#b45309",  label: "En attente" },
  en_production: { bg: "#eff6ff", color: "#2563eb",  label: "En production" },
  pret:          { bg: "#f0fdf0", color: "#1a8f1a",  label: "Prêt" },
  livre:         { bg: "#f0fdf0", color: "#156315",  label: "Livré" },
  annule:        { bg: "#fef2f2", color: "#dc2626",  label: "Annulé" },
};

export default function GestionProducer() {
  const { tr } = useTraduction()
  const [recherche, setRecherche] = useState("");
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const navigate = useNavigate();
  const user = getSessionUser();

  const [tab, setTab]                     = useState<Tab>("dashboard");
  useEffect(() => { setRecherche(""); }, [tab]);
  const [tenant, setTenant]               = useState<EtablissementGestion | null>(null);
  const [dash, setDash]                   = useState<TableauProduction | null>(null);
  const [products, setProducts]           = useState<ProductionProduct[]>([]);
  const [lots, setLots]                   = useState<ProductionLot[]>([]);
  const [orders, setOrders]               = useState<ProductionOrder[]>([]);
  const [staff, setStaff]                 = useState<ProductionStaff[]>([]);
  const [announcements, setAnnouncements] = useState<ProductionAnnouncement[]>([]);
  const [loading, setLoading]             = useState(true);
  const [error, setError]                 = useState("");
  const [saving, setSaving]               = useState(false);

  const [showAddProd, setShowAddProd]   = useState(false);
  const [showAddLot, setShowAddLot]     = useState(false);
  const [showAddOrder, setShowAddOrder] = useState(false);
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [showAddAnn, setShowAddAnn]     = useState(false);

  const [prodForm, setProdForm] = useState({ nom: "", categorie: "", unite: "kg", prix_unitaire: "", stock: "0", description: "" });
  const [lotForm, setLotForm]   = useState({ product_id: "", quantite_prevue: "", date_debut: "", date_fin_prevue: "", notes: "" });
  const [ordForm, setOrdForm]   = useState({ client_nom: "", client_telephone: "", product_id: "", quantite: "", montant_total: "", date_livraison_prevue: "", notes: "" });
  const [stForm, setStForm]     = useState({ nom: "", prenom: "", poste: "Ouvrier", telephone: "", salaire: "" });
  const [annForm, setAnnForm]   = useState({ titre: "", contenu: "", type: "general" });

  const b = BASE;

  useEffect(() => {
    if (!user) { navigate(cheminConnexion(), { replace: true }); return; }
    if (!tenantCode) return;
    loadAll();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tenantCode]);

  useEffect(() => {
    if (!tenantCode || loading) return;
    if (tab === "products")      loadProducts();
    if (tab === "lots")          { loadLots(); loadProducts(); }
    if (tab === "orders")        { loadOrders(); loadProducts(); }
    if (tab === "staff")         loadStaff();
    if (tab === "announcements") loadAnnouncements();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [tab, tenantCode, loading]);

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

  async function loadProducts()      { const r = await fetch(`${b(tenantCode!)}/products`,      { headers: auth() }); const d = await r.json(); if (d.success) setProducts(d.products || []); }
  async function loadLots()          { const r = await fetch(`${b(tenantCode!)}/lots`,          { headers: auth() }); const d = await r.json(); if (d.success) setLots(d.lots || []); }
  async function loadOrders()        { const r = await fetch(`${b(tenantCode!)}/orders`,        { headers: auth() }); const d = await r.json(); if (d.success) setOrders(d.orders || []); }
  async function loadStaff()         { const r = await fetch(`${b(tenantCode!)}/staff`,         { headers: auth() }); const d = await r.json(); if (d.success) setStaff(d.staff || []); }
  async function loadAnnouncements() { const r = await fetch(`${b(tenantCode!)}/announcements`, { headers: auth() }); const d = await r.json(); if (d.success) setAnnouncements(d.announcements || []); }

  // Envoie au serveur et renvoie toujours une réponse lisible : en cas d'échec,
  // le bouton se débloque et l'erreur est affichée (jamais de faux succès).
  async function envoyer(chemin: string, body: object): Promise<ReponseServeur> {
    setSaving(true);
    try {
      const r = await fetch(`${b(tenantCode!)}${chemin}`, { method: "POST", headers: auth(), body: JSON.stringify(body) });
      return await r.json().catch(() => ({ success: false, message: tr("Erreur du serveur ({code}) : rien n'a été enregistré.", { code: r.status }) }));
    } catch {
      return { success: false, message: "Erreur de connexion : rien n'a été enregistré." };
    } finally {
      setSaving(false);
    }
  }

  async function saveProd() {
    if (!prodForm.nom) return alert(tr("Nom requis"));
    const d = await envoyer(`/products`, prodForm);
    if (d.success) { setShowAddProd(false); setProdForm({ nom: "", categorie: "", unite: "kg", prix_unitaire: "", stock: "0", description: "" }); loadProducts(); loadAll(); }
    else alert(trHors(d.message || "Erreur : rien n'a été enregistré."));
  }

  async function adjustStock(id: number, delta: number) {
    if (!(await envoyerGestion(`${b(tenantCode!)}/products/${id}/stock`, { method: "PATCH", headers: auth(), body: JSON.stringify({ delta }) }))) { return; }
    loadProducts();
  }

  async function deleteProd(id: number) {
    if (!confirm(tr("Supprimer ce produit ?"))) return;
    if (!(await envoyerGestion(`${b(tenantCode!)}/products/${id}`, { method: "DELETE", headers: auth() }))) { return; }
    loadProducts(); loadAll();
  }

  async function saveLot() {
    if (!lotForm.product_id || !lotForm.quantite_prevue) return alert(tr("Produit et quantité requis"));
    const d = await envoyer(`/lots`, lotForm);
    if (d.success) { setShowAddLot(false); setLotForm({ product_id: "", quantite_prevue: "", date_debut: "", date_fin_prevue: "", notes: "" }); loadLots(); loadAll(); }
    else alert(trHors(d.message || "Erreur : rien n'a été enregistré."));
  }

  async function patchLot(id: number, statut: string) {
    let qte: string | null = null;
    if (statut === "termine") {
      const q = prompt(trHors("Quantité réellement produite :"), "0");
      if (q === null) return;
      qte = q;
    }
    if (!(await envoyerGestion(`${b(tenantCode!)}/lots/${id}`, { method: "PATCH", headers: auth(), body: JSON.stringify({ statut, quantite_produite: qte }) }))) { return; }
    loadLots(); loadAll();
  }

  async function saveOrder() {
    if (!ordForm.client_nom || !ordForm.product_id || !ordForm.quantite) return alert(tr("Client, produit et quantité requis"));
    const d = await envoyer(`/orders`, ordForm);
    if (d.success) { setShowAddOrder(false); setOrdForm({ client_nom: "", client_telephone: "", product_id: "", quantite: "", montant_total: "", date_livraison_prevue: "", notes: "" }); loadOrders(); loadAll(); }
    else alert(trHors(d.message || "Erreur : rien n'a été enregistré."));
  }

  async function patchOrder(id: number, statut: string) {
    if (!(await envoyerGestion(`${b(tenantCode!)}/orders/${id}`, { method: "PATCH", headers: auth(), body: JSON.stringify({ statut }) }))) { return; }
    loadOrders(); loadAll();
  }

  async function saveStaff() {
    if (!stForm.nom) return alert(tr("Nom requis"));
    const d = await envoyer(`/staff`, stForm);
    if (d.success) { setShowAddStaff(false); setStForm({ nom: "", prenom: "", poste: "Ouvrier", telephone: "", salaire: "" }); loadStaff(); loadAll(); }
    else alert(trHors(d.message || "Erreur : rien n'a été enregistré."));
  }

  async function deleteStaff(id: number) {
    if (!confirm(tr("Retirer ce membre ?"))) return;
    if (!(await envoyerGestion(`${b(tenantCode!)}/staff/${id}`, { method: "DELETE", headers: auth() }))) { return; }
    loadStaff(); loadAll();
  }

  async function saveAnn() {
    if (!annForm.titre || !annForm.contenu) return alert(tr("Titre et contenu requis"));
    const d = await envoyer(`/announcements`, annForm);
    if (d.success) { setShowAddAnn(false); setAnnForm({ titre: "", contenu: "", type: "general" }); loadAnnouncements(); }
    else alert(trHors(d.message || "Erreur : rien n'a été enregistré."));
  }

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 300 }}>
      <div style={{ width: 36, height: 36, border: `4px solid ${COLOR_BDR}`, borderTopColor: COLOR, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
  if (error) return <AccesRefuseGestion message={error} couleur={COLOR} emoji="🏭" />;

  const TABS: { id: Tab; label: string; emoji: string }[] = [
    { id: "dashboard",     label: "Tableau de bord",  emoji: "📊" },
    { id: "products",      label: "Produits",   emoji: "📦" },
    { id: "lots",          label: "Production", emoji: "🏭" },
    { id: "orders",        label: "Commandes",  emoji: "📋" },
    { id: "staff",         label: "Personnel",  emoji: "👷" },
    { id: "announcements", label: "Annonces",   emoji: "📣" },
    { id: "settings", label: "Paramètres", emoji: "⚙️" },
  ];

  const inp: React.CSSProperties = { width: "100%", padding: "8px 12px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: 14, boxSizing: "border-box" };
  const btn = (bg: string, color = "white"): React.CSSProperties => ({ padding: "8px 16px", background: bg, color, border: "none", borderRadius: 6, cursor: "pointer", fontWeight: 600, fontSize: 14 });

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "16px", fontFamily: "system-ui,sans-serif" }}>
      <DynamicAppManifest
        name={tenant?.name || "Gestion"}
        description={trHors("Gestion producteur — {a}", { a: tenant?.name || "" })}
        startUrl={`/gestion-producer/${tenantCode}`}
        themeColor={COLOR}
      />
      <style>{`@media(max-width:640px){.gestion-btn-secondary{display:none!important}}`}</style>

      {/* HEADER */}
      <div style={{ background: GRADIENT, borderRadius: 16, padding: "24px 28px", marginBottom: 24, color: "white" }}>
        <div className="gestion-entete" style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <TenantLogo tenantCode={tenantCode} logoUrl={tenant?.logo_url} fallback="🏭" size={48} radius={12} style={{ background: "rgba(255,255,255,0.15)" }} />
          <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tenant?.name || "Entreprise de Production"}</h1>
            <p style={{ margin: 0, opacity: 0.85, fontSize: 14 }}>{tr("Gestion Interne — Producteur")}</p>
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
          <BoutonRapport base={`/api/producer-mgmt/${tenantCode}`} etablissement={tenant || undefined} couleur={COLOR} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 14, marginBottom: 24 }}>
            {[
              { label: "Produits",          val: dash?.totalProducts || 0,          emoji: "📦" },
              { label: "Lots en cours",     val: dash?.lotsEnCours || 0,            emoji: "🏭", warn: (dash?.lotsEnCours||0) > 0 },
              { label: "Commandes actives", val: dash?.commandesEnAttente || 0,     emoji: "📋", warn: (dash?.commandesEnAttente||0) > 0 },
              { label: "Personnel",         val: dash?.totalStaff || 0,             emoji: "👷" },
              { label: "CA ce mois",        val: fmtMoney(dash?.caCeMois || 0),     emoji: "💵" },
            ].map(s => (
              <div key={s.label} style={{ background: s.warn ? "#fff7ed" : COLOR_BG, border: `1px solid ${s.warn ? "#fed7aa" : COLOR_BDR}`, borderRadius: 10, padding: "14px 16px" }}>
                <div style={{ fontSize: 22, marginBottom: 4 }}>{s.emoji}</div>
                <div style={{ fontWeight: 700, fontSize: 20, color: s.warn ? "#ea580c" : COLOR }}>{s.val}</div>
                <div style={{ fontSize: 12, color: "#64748b" }}>{tr(s.label)}</div>
              </div>
            ))}
          </div>
          {(dash?.recentOrders?.length > 0) && (
            <div style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 16 }}>
              <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>{tr("Dernières commandes")}</h3>
              {dash.recentOrders.map((o) => {
                const st = STATUT_ORDER[o.statut] || STATUT_ORDER.en_attente;
                return (
                  <div key={o.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #f1f5f9", fontSize: 14 }}>
                    <span style={{ fontWeight: 600 }}>{o.client_nom} · {o.produit_nom}</span>
                    <span style={{ background: st.bg, color: st.color, padding: "2px 8px", borderRadius: 12, fontSize: 12, fontWeight: 600 }}>{tr(st.label)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* PRODUITS */}
      {tab === "products" && (
        <div>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{tr("📦 Produits fabriqués")}</h2>
            <button onClick={() => setShowAddProd(true)} style={btn(COLOR)}>{tr("+ Ajouter")}</button>
          </div>
          {showAddProd && (
            <div style={{ background: COLOR_BG, border: `1px solid ${COLOR_BDR}`, borderRadius: 10, padding: 16, marginBottom: 16 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Nom *")}</label><input style={inp} value={prodForm.nom} onChange={e => setProdForm(f => ({ ...f, nom: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Catégorie")}</label><input style={inp} value={prodForm.categorie} onChange={e => setProdForm(f => ({ ...f, categorie: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Unité")}</label>
                  <select style={inp} value={prodForm.unite} onChange={e => setProdForm(f => ({ ...f, unite: e.target.value }))}>
                    {["kg", "tonne", "litre", "pièce", "carton", "sac", "m²", "m³"].map(u => <option key={u} value={u}>{libelle(tr, u)}</option>)}
                  </select>
                </div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Prix unitaire (GNF)")}</label><input style={inp} type="number" value={prodForm.prix_unitaire} onChange={e => setProdForm(f => ({ ...f, prix_unitaire: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Stock initial")}</label><input style={inp} type="number" value={prodForm.stock} onChange={e => setProdForm(f => ({ ...f, stock: e.target.value }))} /></div>
                <div style={{ gridColumn: "1/-1" }}><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Description")}</label><input style={inp} value={prodForm.description} onChange={e => setProdForm(f => ({ ...f, description: e.target.value }))} /></div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={saveProd} disabled={saving} style={btn(COLOR)}>{saving ? "..." : tr("Ajouter")}</button>
                <button onClick={() => setShowAddProd(false)} style={btn("#e2e8f0", "#374151")}>{tr("Annuler")}</button>
              </div>
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 12 }}>
            {products.length === 0 && <p style={{ color: "#94a3b8", fontStyle: "italic" }}>{tr("Aucun produit encore.")}</p>}
            {filtrer(products, recherche).map(p => (
              <div key={p.id} style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14 }}>
                {/* Case photo : la photo apparaît sur le site */}
                <CarreauPhoto tenantCode={tenantCode!} articleId={p.id} imageUrl={p.image_url} couleur={COLOR}
                  onChange={url => setProducts(xs => xs.map(x => x.id === p.id ? { ...x, image_url: url } : x))}
                  style={{ float: "left", marginInlineEnd: 12 }} />
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between" }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{p.nom}</div>
                    {p.categorie && <div style={{ fontSize: 12, color: "#64748b" }}>{p.categorie}</div>}
                    <div style={{ fontSize: 13, color: COLOR, fontWeight: 700, marginTop: 4 }}>{fmtMoney(p.prix_unitaire)} / {p.unite}</div>
                    <div style={{ fontSize: 13, marginTop: 4 }}>{tr("Stock:")}{" "}<strong>{p.stock} {p.unite}</strong></div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <ActionsFiche url={`${BASE(tenantCode!)}/products/${p.id}`} fiche={p} colonnes={["nom", "categorie", "unite", "prix_unitaire", "stock", "description"]} couleur={COLOR} apres={() => { loadProducts(); }} />
                    <button onClick={() => deleteProd(p.id)} style={{ background: "none", border: "none", cursor: "pointer", color: "#dc2626", fontSize: 18 }}>🗑</button>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                  <button onClick={() => adjustStock(p.id, -1)} style={btn("#fef2f2", "#dc2626")}>−1</button>
                  <button onClick={() => adjustStock(p.id, 1)} style={btn("#f0fdf0", "#1a8f1a")}>+1</button>
                  <button onClick={() => { const n = prompt(trHors(`Ajuster le stock (+/−) :`), "10"); if (n) adjustStock(p.id, +n); }} style={btn(COLOR_BG, COLOR)}>±N</button>
                </div>
                {/* Vidéo et message vocal : montrés sur le site avec la photo */}
                <div style={{ clear: "both", paddingTop: 10 }}>
                  <MediasArticle tenantCode={tenantCode!} articleId={p.id} videoUrl={p.video_url} audioUrl={p.audio_url} couleur={COLOR} taille={56} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* LOTS DE PRODUCTION */}
      {tab === "lots" && (
        <div>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{tr("🏭 Lots de production")}</h2>
            <button onClick={() => { setShowAddLot(true); if (!products.length) loadProducts(); }} style={btn(COLOR)}>{tr("+ Nouveau lot")}</button>
          </div>
          {showAddLot && (
            <div style={{ background: COLOR_BG, border: `1px solid ${COLOR_BDR}`, borderRadius: 10, padding: 16, marginBottom: 16 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Produit *")}</label>
                  <select style={inp} value={lotForm.product_id} onChange={e => setLotForm(f => ({ ...f, product_id: e.target.value }))}>
                    <option value="">{tr("Choisir")}</option>
                    {products.map(p => <option key={p.id} value={p.id}>{p.nom} ({p.unite})</option>)}
                  </select>
                </div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Quantité prévue *")}</label><input style={inp} type="number" value={lotForm.quantite_prevue} onChange={e => setLotForm(f => ({ ...f, quantite_prevue: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Date début")}</label><input style={inp} type="date" value={lotForm.date_debut} onChange={e => setLotForm(f => ({ ...f, date_debut: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Date fin prévue")}</label><input style={inp} type="date" value={lotForm.date_fin_prevue} onChange={e => setLotForm(f => ({ ...f, date_fin_prevue: e.target.value }))} /></div>
                <div style={{ gridColumn: "1/-1" }}><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Notes")}</label><input style={inp} value={lotForm.notes} onChange={e => setLotForm(f => ({ ...f, notes: e.target.value }))} /></div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={saveLot} disabled={saving} style={btn(COLOR)}>{saving ? "..." : tr("Créer")}</button>
                <button onClick={() => setShowAddLot(false)} style={btn("#e2e8f0", "#374151")}>{tr("Annuler")}</button>
              </div>
            </div>
          )}
          {lots.length === 0 && <p style={{ color: "#94a3b8", fontStyle: "italic" }}>{tr("Aucun lot encore.")}</p>}
          <ParPage lignes={filtrer(lots, recherche)}>{lot => {
            const st = STATUT_LOT[lot.statut] || STATUT_LOT.en_attente;
            return (
              <div key={lot.id} style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14, marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{lot.produit_nom}</div>
                    <div style={{ fontSize: 13, color: "#64748b" }}>{tr("Prévu:")}{" "}{lot.quantite_prevue}{" "}{tr("· Produit:")}{" "}{lot.quantite_produite || 0}</div>
                    <div style={{ fontSize: 12, color: "#94a3b8" }}>{tr("Début:")}{" "}{fmtDate(lot.date_debut)}{" "}{tr("· Fin prévue:")}{" "}{fmtDate(lot.date_fin_prevue)}</div>
                    {lot.notes && <div style={{ fontSize: 12, color: "#64748b", marginTop: 4, fontStyle: "italic" }}>{lot.notes}</div>}
                  </div>
                  <span style={{ background: st.bg, color: st.color, padding: "4px 10px", borderRadius: 12, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", marginLeft: 12 }}>{tr(st.label)}</span>
                </div>
                {(lot.statut === "en_attente" || lot.statut === "en_cours") && <ActionsFiche url={`${BASE(tenantCode!)}/lots/${lot.id}`} fiche={lot} colonnes={["quantite_prevue", "date_debut", "date_fin_prevue", "notes"]} couleur={COLOR} apres={() => { loadLots(); }} style={{ marginTop: 10 }} />}
                {lot.statut === "en_attente" && (
                  <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                    <button onClick={() => patchLot(lot.id, "en_cours")} style={btn("#eff6ff", "#2563eb")}>{tr("Démarrer")}</button>
                    <button onClick={() => patchLot(lot.id, "annule")} style={btn("#fef2f2", "#dc2626")}>{tr("Annuler")}</button>
                  </div>
                )}
                {lot.statut === "en_cours" && (
                  <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                    <button onClick={() => patchLot(lot.id, "termine")} style={btn(COLOR)}>{tr("Terminer ✓")}</button>
                    <button onClick={() => patchLot(lot.id, "annule")} style={btn("#fef2f2", "#dc2626")}>{tr("Annuler")}</button>
                  </div>
                )}
              </div>
            );
          }}</ParPage>
        </div>
      )}

      {/* COMMANDES */}
      {tab === "orders" && (
        <div>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{tr("📋 Commandes clients")}</h2>
            <button onClick={() => { setShowAddOrder(true); if (!products.length) loadProducts(); }} style={btn(COLOR)}>{tr("+ Nouvelle")}</button>
          </div>
          {showAddOrder && (
            <div style={{ background: COLOR_BG, border: `1px solid ${COLOR_BDR}`, borderRadius: 10, padding: 16, marginBottom: 16 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Client *")}</label><input style={inp} value={ordForm.client_nom} onChange={e => setOrdForm(f => ({ ...f, client_nom: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Téléphone")}</label><input style={inp} value={ordForm.client_telephone} onChange={e => setOrdForm(f => ({ ...f, client_telephone: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Produit *")}</label>
                  <select style={inp} value={ordForm.product_id} onChange={e => setOrdForm(f => ({ ...f, product_id: e.target.value }))}>
                    <option value="">{tr("Choisir")}</option>
                    {products.map(p => <option key={p.id} value={p.id}>{p.nom} ({p.unite})</option>)}
                  </select>
                </div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Quantité *")}</label><input style={inp} type="number" value={ordForm.quantite} onChange={e => setOrdForm(f => ({ ...f, quantite: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Montant total (GNF)")}</label><input style={inp} type="number" value={ordForm.montant_total} onChange={e => setOrdForm(f => ({ ...f, montant_total: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Livraison prévue")}</label><input style={inp} type="date" value={ordForm.date_livraison_prevue} onChange={e => setOrdForm(f => ({ ...f, date_livraison_prevue: e.target.value }))} /></div>
                <div style={{ gridColumn: "1/-1" }}><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Notes")}</label><input style={inp} value={ordForm.notes} onChange={e => setOrdForm(f => ({ ...f, notes: e.target.value }))} /></div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={saveOrder} disabled={saving} style={btn(COLOR)}>{saving ? "..." : tr("Enregistrer")}</button>
                <button onClick={() => setShowAddOrder(false)} style={btn("#e2e8f0", "#374151")}>{tr("Annuler")}</button>
              </div>
            </div>
          )}
          {orders.length === 0 && <p style={{ color: "#94a3b8", fontStyle: "italic" }}>{tr("Aucune commande encore.")}</p>}
          <ParPage lignes={filtrer(orders, recherche)}>{ord => {
            const st = STATUT_ORDER[ord.statut] || STATUT_ORDER.en_attente;
            return (
              <div key={ord.id} style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14, marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{ord.client_nom} {ord.client_telephone && <span style={{ fontSize: 12, color: "#64748b" }}>· {ord.client_telephone}</span>}</div>
                    <div style={{ fontSize: 13, color: "#64748b" }}>{ord.produit_nom} · {ord.quantite}{" "}{tr("unités")}</div>
                    <div style={{ fontSize: 13, color: COLOR, fontWeight: 700 }}>{fmtMoney(ord.montant_total)}</div>
                    {ord.date_livraison_prevue && <div style={{ fontSize: 12, color: "#94a3b8" }}>{tr("Livraison prévue:")}{" "}{fmtDate(ord.date_livraison_prevue)}</div>}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end", marginLeft: 12 }}>
                    <span style={{ background: st.bg, color: st.color, padding: "4px 10px", borderRadius: 12, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>{tr(st.label)}</span>
                    <button onClick={() => imprimerRecu({
                      titre: ord.statut === "livre" ? "Bon de livraison" : "Bon de commande", numero: ord.id, date: ord.date_livraison || ord.created_at,
                      etablissement: tenant || {}, couleur: COLOR, client: ord.client_nom, clientTelephone: ord.client_telephone,
                      details: ord.date_livraison_prevue ? [{ label: "Livraison prévue", valeur: fmtDate(ord.date_livraison_prevue) }] : [],
                      lignes: [{ libelle: ord.produit_nom || "Produit", quantite: ord.quantite, prixUnitaire: +ord.quantite ? Math.round((+ord.montant_total || 0) / +ord.quantite) : undefined, montant: +ord.montant_total || 0 }],
                      total: +ord.montant_total || 0, note: ord.notes,
                    })} style={{ fontSize: 11, border: "1px solid #e2e8f0", background: "#f8fafc", borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontWeight: 600 }}>🖨 {ord.statut === "livre" ? tr("Bon de livraison") : tr("Bon de commande")}</button>
                  </div>
                </div>
                {estVenteMoftal(ord) ? <VenteMoftal notes={ord.notes} /> : <ActionsFiche url={`${BASE(tenantCode!)}/orders/${ord.id}`} fiche={ord} colonnes={["client_nom", "client_telephone", "quantite", "montant_total", "date_livraison_prevue", "notes"]} couleur={COLOR} apres={() => { loadOrders(); loadDash(); }} style={{ marginTop: 10 }} />}
                {ord.statut !== "livre" && ord.statut !== "annule" && (
                  <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                    {ord.statut === "en_attente"    && <button onClick={() => patchOrder(ord.id, "en_production")} style={btn("#eff6ff", "#2563eb")}>{tr("En production")}</button>}
                    {ord.statut === "en_production" && <button onClick={() => patchOrder(ord.id, "pret")}          style={btn("#f0fdf0", "#1a8f1a")}>{tr("Prêt")}</button>}
                    {ord.statut === "pret" && !estVenteMoftal(ord) && <button onClick={() => patchOrder(ord.id, "livre")}         style={btn(COLOR)}>{tr("Livré ✓")}</button>}
                    {!estVenteMoftal(ord) && <button onClick={() => patchOrder(ord.id, "annule")} style={btn("#fef2f2", "#dc2626")}>{tr("Annuler")}</button>}
                  </div>
                )}
              </div>
            );
          }}</ParPage>
        </div>
      )}

      {/* PERSONNEL */}
      {tab === "staff" && (
        <div>
          <BarreRecherche valeur={recherche} onChange={setRecherche} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{tr("👷 Personnel")}</h2>
            <button onClick={() => setShowAddStaff(true)} style={btn(COLOR)}>{tr("+ Ajouter")}</button>
          </div>
          {showAddStaff && (
            <div style={{ background: COLOR_BG, border: `1px solid ${COLOR_BDR}`, borderRadius: 10, padding: 16, marginBottom: 16 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Nom *")}</label><input style={inp} value={stForm.nom} onChange={e => setStForm(f => ({ ...f, nom: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Prénom")}</label><input style={inp} value={stForm.prenom} onChange={e => setStForm(f => ({ ...f, prenom: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Poste")}</label>
                  <select style={inp} value={stForm.poste} onChange={e => setStForm(f => ({ ...f, poste: e.target.value }))}>
                    {["Ouvrier", "Chef d'atelier", "Technicien", "Contrôleur qualité", "Magasinier", "Directeur production"].map(p => <option key={p} value={p}>{libelle(tr, p)}</option>)}
                  </select>
                </div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Téléphone")}</label><input style={inp} value={stForm.telephone} onChange={e => setStForm(f => ({ ...f, telephone: e.target.value }))} /></div>
                <div><label style={{ fontSize: 12, color: "#64748b" }}>{tr("Salaire (GNF)")}</label><input style={inp} type="number" value={stForm.salaire} onChange={e => setStForm(f => ({ ...f, salaire: e.target.value }))} /></div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={saveStaff} disabled={saving} style={btn(COLOR)}>{saving ? "..." : tr("Ajouter")}</button>
                <button onClick={() => setShowAddStaff(false)} style={btn("#e2e8f0", "#374151")}>{tr("Annuler")}</button>
              </div>
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 12 }}>
            {staff.length === 0 && <p style={{ color: "#94a3b8", fontStyle: "italic" }}>{tr("Aucun membre du personnel.")}</p>}
            {filtrer(staff, recherche).map(s => (
              <div key={s.id} style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: 14 }}>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between" }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{s.nom} {s.prenom}</div>
                    <div style={{ fontSize: 13, color: COLOR }}>{s.poste}</div>
                    {s.telephone && <div style={{ fontSize: 12, color: "#64748b" }}>📞 {s.telephone}</div>}
                    {s.salaire > 0 && <div style={{ fontSize: 12, color: "#64748b" }}>{tr("Salaire:")}{" "}{fmtMoney(s.salaire)}</div>}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <ActionsFiche url={`${BASE(tenantCode!)}/staff/${s.id}`} fiche={s} colonnes={["nom", "prenom", "poste", "telephone", "salaire"]} choix={{ poste: ["Ouvrier", "Chef d'atelier", "Technicien", "Contrôleur qualité", "Magasinier", "Directeur production"] }} couleur={COLOR} apres={() => { loadStaff(); }} />
                    <button onClick={() => deleteStaff(s.id)} style={{ background: "none", border: "none", cursor: "pointer", color: "#dc2626", fontSize: 18 }}>🗑</button>
                  </div>
                </div>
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
                    {["general", "recrutement", "appel_offre", "evenement"].map(t => <option key={t} value={t}>{libelle(tr, t)}</option>)}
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
              <ActionsFiche url={`${BASE(tenantCode!)}/announcements/${a.id}`} fiche={a} colonnes={["titre", "contenu", "type"]} choix={{ type: ["general", "recrutement", "appel_offre", "evenement"] }} couleur={COLOR} apres={() => { loadAnnouncements(); }} supprimer="Supprimer cette annonce ?" style={{ marginTop: 10 }} />
            </div>
          ))}
        </div>
      )}
      {/* ── PARAMÈTRES : identifiant, renseignements, langue, abonnement ── */}
      {tab === "settings" && (
        <div style={{ maxWidth: 640, display: "grid", gap: 16 }}>
          <TenantCodeCard code={tenantCode} />
          <RenseignementsEtablissement base={BASE(tenantCode!)} tenantCode={tenantCode} tenant={tenant} couleur={COLOR} emoji="🏭"
            titre="Renseignements de l'entreprise" nomLabel="Nom de l'entreprise *" descriptionAide="Ce que vous produisez, vos zones de livraison…"
            horairesAide="Ex : Lun-Ven 8h-17h" onSaved={setTenant} />
          <ParametreLangue />
          <ParametresEspacePro />
        </div>
      )}
    </div>
  );
}
