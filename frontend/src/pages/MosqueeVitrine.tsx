import { trHors, localeDate } from "../i18n/traduction";
import AvisVerifies from "../components/AvisVerifies";
import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { config } from "../config/api";
import ProPublicationsWidget from "../components/ProPublicationsWidget";
import LogoEtablissement from "../components/LogoEtablissement";
import { CouverturePhotoSite, GalerieVitrine } from "../components/PhotosVitrine";
import { usePhotosSite } from "../utils/photosSite";
import { useTraduction } from "../i18n/traduction";
import { useEnteteEtablissement } from "../utils/entetePage";
import type { EtablissementPublic, DonneesVitrine, ImamVitrine, AnnonceVitrine, PredicationVitrine } from "../types/vitrine";
import BoutonRetour from "../components/BoutonRetour";

const API = (config.API_BASE_URL || "http://localhost:7777/api").replace(/\/api\/?$/, "");

const EMERALD      = "#1a8f1a";
const EMERALD_LIGHT= "#22a722";

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
}
function fmtDate(d: string) { return d ? new Date(d).toLocaleDateString(localeDate()) : ""; }

export default function MosqueeVitrine() {
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const photos = usePhotosSite(tenantCode);
  const navigate = useNavigate();
  const { tr } = useTraduction();
  const [mosque, setMosque]   = useState<EtablissementPublic | null>(null);
  useEnteteEtablissement(mosque?.name, mosque?.description);
  const [data, setData]       = useState<DonneesVitrine<{ imams: ImamVitrine[]; announcements: AnnonceVitrine[]; predications: PredicationVitrine[] }> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  // detect if route is imam or mosque
  const isImam = window.location.pathname.startsWith("/imam/");
  const apiType = isImam ? "imam" : "mosque";

  useEffect(() => {
    const code = tenantCode!;
    Promise.all([
      fetch(`${API}/api/pro-public/${apiType}/${code}`).then(r => r.json()),
      fetch(`${API}/api/pro-public/${apiType}/${code}/data`).then(r => r.json()),
    ]).then(([t, d]) => {
      if (t.success) setMosque(t.tenant);
      else setError(trHors((t.message || "Mosquée introuvable")));
      if (d.success) setData(d);
    }).catch(() => setError(trHors("Impossible de charger la mosquée.")))
      .finally(() => setLoading(false));
  }, [tenantCode, apiType]);

  if (loading) return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "white" }}>
      <BoutonRetour forme="sombre" secours="/" className="absolute top-3 left-2" />
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 48, height: 48, border: `3px solid #bbf7bb`, borderTopColor: EMERALD, borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 16px" }} />
        <p style={{ color: "#334155", fontSize: 14, fontWeight: 600 }}>{tr("Chargement en cours...")}</p>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    </div>
  );

  if (error || !mosque) return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", height: "100vh" }}>
      <BoutonRetour forme="sombre" secours="/" className="absolute top-3 left-2" />
      <div style={{ textAlign: "center", maxWidth: 400, padding: "0 24px" }}>
        <div style={{ fontSize: 56, marginBottom: 16 }}>🕌</div>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>{tr("Mosquée introuvable")}</h2>
        <p style={{ color: "#64748b", marginBottom: 24 }}>{error && tr(error)}</p>
        <button onClick={() => navigate("/")} style={{ padding: "10px 24px", background: EMERALD, color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 600 }}>{tr("Retour à l'accueil")}</button>
      </div>
    </div>
  );

  const stats   = data?.stats || {};
  const imams   = data?.imams || [];
  // Mosquée : annonces ; réseau d'imams : prédications (mêmes cartes)
  const annList: (Partial<AnnonceVitrine> & Partial<PredicationVitrine>)[] = [...(data?.announcements || []), ...(data?.predications || [])];

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", color: "#0f172a", minHeight: "100vh" }}>
      <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes fadeUp{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}
        .vn-link{color:#334155;font-weight:500;font-size:14px;cursor:pointer;padding:6px 4px;border:none;background:none;border-bottom:2px solid transparent;transition:all 0.2s;}
        .vn-link:hover{color:#0f172a;border-bottom-color:${EMERALD};}
        .ann-card{transition:all 0.2s;} .ann-card:hover{transform:translateY(-2px);box-shadow:0 6px 20px rgba(0,0,0,0.08) !important;}
        @media(max-width:768px){.hero-t{font-size:26px !important}.stats-g{grid-template-columns:1fr 1fr !important}}
      `}</style>

      {/* TOP BAR */}
      <div style={{ background: "#f8fafc", color: "#334155", fontSize: 12, padding: "6px 0", borderBottom: "1px solid #e2e8f0" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 20px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
            {mosque.phone   && <span>📞 {mosque.phone}</span>}
            {mosque.email   && <span>✉ {mosque.email}</span>}
            {mosque.address && <span>📍 {mosque.address}</span>}
          </div>
        </div>
      </div>

      {/* NAVBAR */}
      <nav style={{ background: "white", borderBottom: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(15,23,42,0.06)", position: "sticky", top: 0, zIndex: 100 }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 20px", display: "flex", alignItems: "center", justifyContent: "space-between", height: 64 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <BoutonRetour forme="sombre" secours="/" className="-ml-3 -mr-2" />
            <div style={{ width: 42, height: 42, borderRadius: 10, background: "white", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <LogoEtablissement src={mosque.logo_url} name={mosque.name} fontSize={22} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 17, color: "#0f172a", lineHeight: 1.1 }}>{mosque.name}</div>
              <div style={{ fontSize: 10, color: "#64748b", fontFamily: "monospace" }}>{tr("Mosquée")}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
            {[["Accueil","hero"],["Imams","imams"],["Annonces","announcements"],["Contact","contact"]].map(([lbl,id]) => (
              <button key={id} className="vn-link" onClick={() => scrollTo(id)}>{tr(lbl)}</button>
            ))}
          </div>
        </div>
      </nav>

      {/* PHOTO DE COUVERTURE (ajoutée depuis l'Espace Pro) */}
      <CouverturePhotoSite photos={photos} nom={mosque?.name} />

      {/* HERO */}
      <section id="hero" style={{ background: "white", padding: "80px 20px 100px", textAlign: "center", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "relative", zIndex: 1, maxWidth: 700, margin: "0 auto", animation: "fadeUp 0.6s ease" }}>
          <div style={{ width: 88, height: 88, borderRadius: 22, background: "white", margin: "0 auto 24px", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", border: "1px solid #e2e8f0" }}>
            <LogoEtablissement src={mosque.logo_url} name={mosque.name} fontSize={46} />
          </div>
          <div style={{ fontSize: 14, color: "#64748b", marginBottom: 8 }}>السلام عليكم ورحمة الله وبركاته</div>
          <h1 className="hero-t" style={{ fontSize: 40, fontWeight: 800, color: "#0f172a", margin: "0 0 16px", lineHeight: 1.2 }}>{mosque.name}</h1>
          <p style={{ fontSize: 17, color: "#334155", marginBottom: 36, lineHeight: 1.65, maxWidth: 560, margin: "0 auto 36px" }}>
            {mosque.description || tr("Votre mosquée — un lieu de prière, de savoir et de fraternité. Bienvenue dans notre communauté islamique.")}
          </p>
          <div style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={() => scrollTo("announcements")} style={{ background: EMERALD, color: "white", border: "none", borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer", boxShadow: "0 4px 14px rgba(15,23,42,0.12)" }}>
              {tr("Actualités & Annonces")}
            </button>
            <button onClick={() => scrollTo("contact")} style={{ background: "white", color: EMERALD, border: `1.5px solid ${EMERALD}`, borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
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
            { icon: "🕌", val: isImam ? `${stats.imams || 0}` : `${stats.members || 0}`, label: isImam ? "Imams du réseau" : "Fidèles inscrits" },
            { icon: "📢", val: `${(stats.announcements || 0) + (stats.predications || 0) || annList.length}`, label: "Annonces & Prédications" },
            { icon: "🕐", val: "5x", label: "Prières quotidiennes" },
            { icon: "🤲", val: "Communauté", label: "Fraternité & Unité" },
          ].filter(s => String(s.val) !== "0").map((s, i) => (
            <div key={i} style={{ flex: "1 1 140px", maxWidth: 260, boxSizing: "border-box", background: "white", borderRadius: 14, padding: "20px 16px", textAlign: "center", boxShadow: "0 8px 32px rgba(0,0,0,0.1)", border: "1px solid #f1f5f9" }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>{s.icon}</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: EMERALD, marginBottom: 4 }}>{tr(s.val)}</div>
              <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>{tr(s.label)}</div>
            </div>
          ))}
        </div>
      </section>

      {/* HORAIRES PRIÈRES */}
      <section style={{ background: "#f8fafc", padding: "60px 20px" }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: 40 }}>
            <span style={{ background: `${EMERALD}18`, color: EMERALD, padding: "4px 14px", borderRadius: 20, fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>{tr("Horaires")}</span>
            <h2 style={{ fontSize: 32, fontWeight: 800, margin: "12px 0 12px", color: "#0f172a" }}>{tr("Horaires des Prières")}</h2>
            <p style={{ color: "#64748b", fontSize: 15 }}>{tr("Les horaires varient selon la saison. Contactez-nous pour les horaires exacts.")}</p>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 16 }}>
            {[["Fajr","🌅"],["Dhuhr","☀️"],["Asr","🌤️"],["Maghrib","🌇"],["Isha","🌙"]].map(([name, icon]) => (
              <div key={name} style={{ background: "white", borderRadius: 14, padding: "20px 12px", textAlign: "center", border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>
                <div style={{ fontSize: 28, marginBottom: 8 }}>{icon}</div>
                <div style={{ fontWeight: 700, fontSize: 15, color: "#0f172a", marginBottom: 4 }}>{name}</div>
                <div style={{ fontSize: 11, color: "#94a3b8" }}>{tr("Voir mosquée")}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* IMAMS */}
      {imams.length > 0 && (
        <section id="imams" style={{ background: "white", padding: "60px 20px" }}>
          <div style={{ maxWidth: 1100, margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: 40 }}>
              <h2 style={{ fontSize: 32, fontWeight: 800, color: "#0f172a", marginBottom: 8 }}>{tr("Nos Imams")}</h2>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 20 }}>
              {imams.map((imam, i) => (
                <div key={i} style={{ background: "white", borderRadius: 16, padding: "24px 20px", textAlign: "center", border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>
                  <div style={{ width: 64, height: 64, borderRadius: "50%", background: `linear-gradient(135deg,${EMERALD},${EMERALD_LIGHT})`, margin: "0 auto 14px", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 22, fontWeight: 700 }}>
                    {(imam.prenom || "?").charAt(0)}{(imam.nom || "?").charAt(0)}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "#0f172a", marginBottom: 4 }}>{imam.prenom} {imam.nom}</div>
                  {(imam.rang || imam.specialite) && <div style={{ fontSize: 12, color: EMERALD, fontWeight: 600 }}>{imam.rang || imam.specialite}</div>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ANNONCES */}
      {annList.length > 0 && (
        <section id="announcements" style={{ background: "#f8fafc", padding: "60px 20px" }}>
          <div style={{ maxWidth: 900, margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: 40 }}>
              <h2 style={{ fontSize: 32, fontWeight: 800, color: "#0f172a", marginBottom: 8 }}>{tr("Annonces & Actualités")}</h2>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {annList.map((ann, i) => (
                <div key={i} className="ann-card" style={{ background: "white", borderRadius: 14, padding: "20px 24px", border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>
                  <div style={{ fontWeight: 700, fontSize: 16, color: "#0f172a", marginBottom: 6 }}>{ann.titre || ann.theme}</div>
                  {ann.contenu && <div style={{ fontSize: 14, color: "#475569", lineHeight: 1.6 }}>{ann.contenu}</div>}
                  {(ann.created_at || ann.date_pred) && (
                    <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 8 }}>{fmtDate(ann.created_at || ann.date_pred)}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* CONTACT */}
      <section id="contact" style={{ background: "white", padding: "60px 20px" }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: 44 }}>
            <h2 style={{ fontSize: 30, fontWeight: 800, color: "#0f172a", marginBottom: 8 }}>{tr("Nous Contacter")}</h2>
          </div>
          <div className="grille-contacts" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 24, maxWidth: 780, margin: "0 auto" }}>
            {[
              { icon: "📞", label: "Téléphone", val: mosque.phone || tr("Après rendez-vous accepté") },
              { icon: "✉️", label: "Email", val: mosque.email || tr("Après rendez-vous accepté") },
              { icon: "📍", label: "Adresse", val: mosque.address || tr("Non renseignée") },
            ].map((item, i) => (
              <div key={i} style={{ textAlign: "center", padding: "28px 20px", border: "1px solid #e2e8f0", borderRadius: 16, background: "#f8fafc" }}>
                <div style={{ fontSize: 36, marginBottom: 12 }}>{item.icon}</div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>{tr(item.label)}</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#0f172a" }}>{item.val}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <GalerieVitrine photos={photos} couleur="#059669" />

      <ProPublicationsWidget tenantCode={tenantCode!} accentColor="#059669" accentDark="#064e3b" />

      {/* FOOTER */}
      <AvisVerifies tenantCode={tenantCode} />

      <footer style={{ background: "#f8fafc", color: "#64748b", borderTop: "1px solid #e2e8f0", padding: "32px 20px", textAlign: "center" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <div style={{ fontWeight: 700, fontSize: 16, color: "#0f172a", marginBottom: 8 }}>{mosque.name}</div>
          <p style={{ fontSize: 12, margin: "0 0 8px" }}>{tr("Mosquée")}</p>
          <div style={{ borderTop: "1px solid #e2e8f0", marginTop: 16, paddingTop: 16, fontSize: 11 }}>
            <button onClick={() => navigate("/")} style={{ marginLeft: 16, color: "#64748b", background: "none", border: "none", cursor: "pointer", fontSize: 11, textDecoration: "underline" }}><img src="/logo-moftal.svg" alt="" style={{ width: 14, height: 14, verticalAlign: "middle", marginRight: 5, background: "white", borderRadius: 4, padding: 1 }} />{tr("Retour à la plateforme")}</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
