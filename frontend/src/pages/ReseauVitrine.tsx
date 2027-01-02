import { trHors, localeDate } from "../i18n/traduction";
import AvisVerifies from "../components/AvisVerifies";
import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { config } from "../config/api";
import ProPublicationsWidget from "../components/ProPublicationsWidget";
import LogoEtablissement from "../components/LogoEtablissement";
import { CouverturePhotoSite, GalerieVitrine } from "../components/PhotosVitrine";
import { usePhotosSite } from "../utils/photosSite";
import EcrireAuSite from "../components/EcrireAuSite";
import { useTraduction } from "../i18n/traduction";
import { useEnteteEtablissement } from "../utils/entetePage";
import type { EtablissementPublic, DonneesVitrine, MembreVitrine, AnnonceVitrine } from "../types/vitrine";
import BoutonRetour from "../components/BoutonRetour";

const API = (config.API_BASE_URL || "http://localhost:7777/api").replace(/\/api\/?$/, "");

const VIOLET      = "#7c3aed";
const VIOLET_DARK = "#5b21b6";
const VIOLET_LIGHT= "#8b5cf6";

function scrollTo(id: string) { document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); }
function fmtDate(d: string)   { return d ? new Date(d).toLocaleDateString(localeDate()) : ""; }

export default function ReseauVitrine() {
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const photos = usePhotosSite(tenantCode);
  const navigate = useNavigate();
  const { tr } = useTraduction();
  const [reseau, setReseau]   = useState<EtablissementPublic | null>(null);
  useEnteteEtablissement(reseau?.name, reseau?.description);
  const [data, setData]       = useState<DonneesVitrine<{ members: MembreVitrine[]; announcements: AnnonceVitrine[] }> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  useEffect(() => {
    const code = tenantCode!;
    Promise.all([
      fetch(`${API}/api/pro-public/reseau/${code}`).then(r => r.json()),
      fetch(`${API}/api/pro-public/reseau/${code}/data`).then(r => r.json()),
    ]).then(([t, d]) => {
      if (t.success) setReseau(t.tenant);
      else setError(trHors((t.message || "Réseau introuvable")));
      if (d.success) setData(d);
    }).catch(() => setError(trHors("Impossible de charger ce réseau.")))
      .finally(() => setLoading(false));
  }, [tenantCode]);

  if (loading) return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "white" }}>
      <BoutonRetour forme="sombre" secours="/" className="absolute top-3 left-2" />
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 48, height: 48, border: `3px solid #ddd6fe`, borderTopColor: VIOLET, borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 16px" }} />
        <p style={{ color: VIOLET_DARK, fontSize: 14, fontWeight: 600 }}>{tr("Chargement...")}</p>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    </div>
  );

  if (error || !reseau) return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", height: "100vh" }}>
      <BoutonRetour forme="sombre" secours="/" className="absolute top-3 left-2" />
      <div style={{ textAlign: "center", maxWidth: 400, padding: "0 24px" }}>
        <div style={{ fontSize: 56, marginBottom: 16 }}>🌐</div>
        <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>{tr("Réseau introuvable")}</h2>
        <p style={{ color: "#64748b", marginBottom: 24 }}>{error && tr(error)}</p>
        <button onClick={() => navigate("/")} style={{ padding: "10px 24px", background: VIOLET, color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 600 }}>{tr("Retour")}</button>
      </div>
    </div>
  );

  const stats     = data?.stats || {};
  const members   = data?.members || [];
  const announces = data?.announcements || [];

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", color: "#0f172a", minHeight: "100vh" }}>
      <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes fadeUp{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}
        .vn-link{color:#334155;font-weight:500;font-size:14px;cursor:pointer;padding:6px 4px;border:none;background:none;border-bottom:2px solid transparent;transition:all 0.2s;}
        .vn-link:hover{color:#0f172a;border-bottom-color:${VIOLET};}
        .mem-card{transition:all 0.25s;} .mem-card:hover{transform:translateY(-3px);box-shadow:0 8px 24px rgba(124,58,237,0.12) !important;}
        @media(max-width:768px){.hero-t{font-size:26px !important}.stats-g{grid-template-columns:1fr 1fr !important}.mem-g{grid-template-columns:1fr 1fr !important}}
        @media(max-width:480px){.mem-g{grid-template-columns:1fr !important}}
      `}</style>

      {/* TOP BAR */}
      <div style={{ background: "#f8fafc", color: "#64748b", borderBottom: "1px solid #e2e8f0", fontSize: 12, padding: "6px 0" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 20px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
            {reseau.phone   && <span>📞 {reseau.phone}</span>}
            {reseau.email   && <span>✉ {reseau.email}</span>}
            {reseau.address && <span>📍 {reseau.address}</span>}
          </div>
        </div>
      </div>

      {/* NAVBAR */}
      <nav style={{ background: "white", borderBottom: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(15,23,42,0.06)", position: "sticky", top: 0, zIndex: 100 }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 20px", display: "flex", alignItems: "center", justifyContent: "space-between", height: 64 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <BoutonRetour forme="sombre" secours="/" className="-ml-3 -mr-2" />
            <div style={{ width: 42, height: 42, borderRadius: 10, background: "white", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <LogoEtablissement src={reseau.logo_url} name={reseau.name} fontSize={22} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 17, color: "#0f172a" }}>{reseau.name}</div>
              <div style={{ fontSize: 10, color: "#64748b", fontFamily: "monospace" }}>{tr("Réseau Pro")}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 20 }}>
            {[["Accueil","hero"],["Membres","members"],["Actualités","news"],["Rejoindre","join"]].map(([lbl,id]) => (
              <button key={id} className="vn-link" onClick={() => scrollTo(id)}>{tr(lbl)}</button>
            ))}
          </div>
        </div>
      </nav>

      {/* PHOTO DE COUVERTURE (ajoutée depuis l'Espace Pro) */}
      <CouverturePhotoSite photos={photos} nom={reseau?.name} />

      {/* HERO */}
      <section id="hero" style={{ background: "white", padding: "80px 20px 100px", textAlign: "center", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "relative", zIndex: 1, maxWidth: 700, margin: "0 auto", animation: "fadeUp 0.6s ease" }}>
          <div style={{ width: 88, height: 88, borderRadius: 22, background: "white", margin: "0 auto 24px", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", border: "1px solid #e2e8f0" }}>
            <LogoEtablissement src={reseau.logo_url} name={reseau.name} fontSize={46} />
          </div>
          <h1 className="hero-t" style={{ fontSize: 40, fontWeight: 800, color: "#0f172a", margin: "0 0 16px", lineHeight: 1.2 }}>{reseau.name}</h1>
          <p style={{ fontSize: 17, color: "#334155", marginBottom: 36, lineHeight: 1.65, maxWidth: 560, margin: "0 auto 36px" }}>
            {reseau.description || tr("Un réseau de professionnels unis pour partager, collaborer et créer des opportunités ensemble. Rejoignez une communauté dynamique.")}
          </p>
          <div style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={() => scrollTo("members")} style={{ background: VIOLET, color: "white", border: "none", borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer", boxShadow: "0 4px 14px rgba(15,23,42,0.12)" }}>
              {tr("Voir les membres")}
            </button>
            <button onClick={() => scrollTo("join")} style={{ background: "white", color: VIOLET, border: `1.5px solid ${VIOLET}`, borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
              {tr("Nous rejoindre")}
            </button>
          </div>
        </div>
        <div style={{ position: "absolute", bottom: -1, left: 0, right: 0 }}>
          <svg viewBox="0 0 1440 60" fill="white" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" style={{ display: "block", width: "100%", height: 60 }}>
            <path d="M0,30 C360,60 1080,0 1440,30 L1440,60 L0,60 Z" />
          </svg>
        </div>
      </section>

      {/* STATS */}
      <section style={{ background: "white", padding: "0 20px 48px" }}>
        <div className="stats-g" style={{ maxWidth: 1100, margin: "0 auto", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 20, transform: "translateY(-30px)" }}>
          {[
            { icon: "👥", val: `${stats.members || 0}`, label: "Membres actifs" },
            { icon: "🚀", val: `${stats.projects || 0}`, label: "Projets collaboratifs" },
            { icon: "📢", val: `${stats.announcements || 0}`, label: "Annonces" },
            { icon: "🤝", val: tr("Synergies"), label: "Notre valeur ajoutée" },
          ].filter(s => String(s.val) !== "0").map((s, i) => (
            <div key={i} style={{ flex: "1 1 140px", maxWidth: 260, boxSizing: "border-box", background: "white", borderRadius: 14, padding: "20px 16px", textAlign: "center", boxShadow: "0 8px 32px rgba(0,0,0,0.1)", border: "1px solid #f1f5f9" }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>{s.icon}</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: VIOLET, marginBottom: 4 }}>{s.val}</div>
              <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>{tr(s.label)}</div>
            </div>
          ))}
        </div>
      </section>

      {/* MEMBRES */}
      {members.length > 0 && (
        <section id="members" style={{ background: "#f8fafc", padding: "60px 20px" }}>
          <div style={{ maxWidth: 1100, margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: 48 }}>
              <span style={{ background: `${VIOLET}18`, color: VIOLET, padding: "4px 14px", borderRadius: 20, fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>{tr("La communauté")}</span>
              <h2 style={{ fontSize: 32, fontWeight: 800, margin: "12px 0 12px", color: "#0f172a" }}>{tr("Nos Membres")}</h2>
            </div>
            <div className="mem-g" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 20 }}>
              {members.map((m, i) => (
                <div key={i} className="mem-card" style={{ background: "white", borderRadius: 16, padding: "24px 20px", textAlign: "center", border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>
                  <div style={{ width: 64, height: 64, borderRadius: "50%", background: `linear-gradient(135deg,${VIOLET},${VIOLET_LIGHT})`, margin: "0 auto 14px", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 22, fontWeight: 700 }}>
                    {(m.prenom || "?").charAt(0)}{(m.nom || "?").charAt(0)}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "#0f172a", marginBottom: 4 }}>{m.prenom} {m.nom}</div>
                  {m.poste && <div style={{ fontSize: 12, color: VIOLET, fontWeight: 600, marginBottom: 2 }}>{m.poste}</div>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ANNONCES */}
      {announces.length > 0 && (
        <section id="news" style={{ background: "white", padding: "60px 20px" }}>
          <div style={{ maxWidth: 900, margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: 40 }}>
              <h2 style={{ fontSize: 32, fontWeight: 800, color: "#0f172a" }}>{tr("Actualités du réseau")}</h2>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {announces.map((ann, i) => (
                <div key={i} style={{ background: "#f8fafc", borderRadius: 12, padding: "18px 24px", border: "1px solid #e2e8f0" }}>
                  <div style={{ fontWeight: 700, fontSize: 15, color: "#0f172a", marginBottom: 4 }}>{ann.titre}</div>
                  {ann.contenu && <div style={{ fontSize: 13, color: "#475569" }}>{ann.contenu}</div>}
                  <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 6 }}>{fmtDate(ann.created_at)}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* REJOINDRE */}
      <section id="join" style={{ background: "#f8fafc", padding: "60px 20px", color: "#0f172a", textAlign: "center" }}>
        <div style={{ maxWidth: 600, margin: "0 auto" }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🌐</div>
          <h2 style={{ fontSize: 26, fontWeight: 800, marginBottom: 12 }}>{tr("Rejoindre le réseau")}</h2>
          <p style={{ fontSize: 15, color: "#334155", lineHeight: 1.7, marginBottom: 32 }}>
            {tr("Vous êtes professionnel et souhaitez rejoindre notre réseau ? Contactez-nous pour intégrer notre communauté et accéder à des opportunités exclusives.")}
          </p>
          <EcrireAuSite tenantCode={tenantCode!} nomEtablissement={reseau.name} couleur={VIOLET} objet={trHors("Demande d'adhésion")}
                messageInitial={tr("Bonjour, je souhaite rejoindre votre réseau professionnel.")}
                style={{ background: VIOLET, color: "white", border: "none", borderRadius: 12, padding: "14px 36px", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
                {tr("✉️ Nous écrire")}
              </EcrireAuSite>
          <div className="grille-contacts" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16, marginTop: 36 }}>
            {[
              { icon: "📞", label: "Téléphone", val: reseau.phone || "—" },
              { icon: "✉️", label: "Email", val: reseau.email || "—" },
              { icon: "📍", label: "Adresse", val: reseau.address || "—" },
            ].map((item, i) => (
              <div key={i} style={{ background: "white", borderRadius: 12, padding: "16px 12px", border: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 24, marginBottom: 6 }}>{item.icon}</div>
                <div style={{ fontSize: 10, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 4 }}>{tr(item.label)}</div>
                <div style={{ fontSize: 12, fontWeight: 600 }}>{item.val}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <GalerieVitrine photos={photos} couleur="#7c3aed" />

      <ProPublicationsWidget tenantCode={tenantCode!} accentColor="#7c3aed" accentDark="#3b0764" />

      {/* FOOTER */}
      <AvisVerifies tenantCode={tenantCode} />

      <footer style={{ background: "#f8fafc", color: "#64748b", borderTop: "1px solid #e2e8f0", padding: "32px 20px", textAlign: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 16, color: "#0f172a", marginBottom: 8 }}>{reseau.name}</div>
        <p style={{ fontSize: 12, margin: "0 0 8px" }}>{tr("Réseau Professionnel")}</p>
        <div style={{ borderTop: "1px solid #e2e8f0", marginTop: 16, paddingTop: 16, fontSize: 11 }}>
          <button onClick={() => navigate("/")} style={{ marginLeft: 16, color: "#64748b", background: "none", border: "none", cursor: "pointer", fontSize: 11, textDecoration: "underline" }}><img src="/logo-moftal.svg" alt="" style={{ width: 14, height: 14, verticalAlign: "middle", marginRight: 5, background: "white", borderRadius: 4, padding: 1 }} />{tr("Retour à la plateforme")}</button>
        </div>
      </footer>
    </div>
  );
}
