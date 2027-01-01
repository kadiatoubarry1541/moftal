import AvisVerifies from "../components/AvisVerifies";
import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { config } from "../config/api";
import ProPublicationsWidget from "../components/ProPublicationsWidget";
import LogoEtablissement from "../components/LogoEtablissement";
import { CouverturePhotoSite, GalerieVitrine } from "../components/PhotosVitrine";
import { usePhotosSite } from "../utils/photosSite";
import EcrireAuSite from "../components/EcrireAuSite";
import { useTraduction, trHors, localeDate } from "../i18n/traduction";
import { useEnteteEtablissement } from "../utils/entetePage";
import type { EtablissementPublic, DonneesVitrine, TrajetVitrine } from "../types/vitrine";
import BoutonRetour from "../components/BoutonRetour";

const API = (config.API_BASE_URL || "http://localhost:7777/api").replace(/\/api\/?$/, "");

const SKY      = "#0284c7";
const SKY_DARK = "#075985";

function scrollTo(id: string) { document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); }
function fmtDate(d: string)   { return d ? new Date(d).toLocaleDateString(localeDate()) : "—"; }
function fmtMoney(n: number)  { return Number(n) ? (Number(n) || 0).toLocaleString("fr-FR") + " GNF" : trHors("Sur demande"); }

export default function TransportVitrine() {
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const photos = usePhotosSite(tenantCode);
  const navigate = useNavigate();
  const { tr } = useTraduction();
  const [co, setCo]           = useState<EtablissementPublic | null>(null);
  useEnteteEtablissement(co?.name, co?.description);
  const [data, setData]       = useState<DonneesVitrine<{ trips: TrajetVitrine[] }> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  useEffect(() => {
    const code = tenantCode!;
    Promise.all([
      fetch(`${API}/api/pro-public/transport/${code}`).then(r => r.json()),
      fetch(`${API}/api/pro-public/transport/${code}/data`).then(r => r.json()),
    ]).then(([t, d]) => {
      if (t.success) setCo(t.tenant);
      else setError(trHors((t.message || "Compagnie introuvable")));
      if (d.success) setData(d);
    }).catch(() => setError(trHors("Impossible de charger la compagnie.")))
      .finally(() => setLoading(false));
  }, [tenantCode]);

  if (loading) return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "white" }}>
      <BoutonRetour forme="sombre" secours="/" className="absolute top-3 left-2" />
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 48, height: 48, border: `3px solid #bae6fd`, borderTopColor: SKY, borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 16px" }} />
        <p style={{ color: SKY_DARK, fontSize: 14, fontWeight: 600 }}>{tr("Chargement...")}</p>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    </div>
  );

  if (error || !co) return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", height: "100vh" }}>
      <BoutonRetour forme="sombre" secours="/" className="absolute top-3 left-2" />
      <div style={{ textAlign: "center", maxWidth: 400, padding: "0 24px" }}>
        <div style={{ fontSize: 56, marginBottom: 16 }}>🚌</div>
        <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>{tr("Compagnie introuvable")}</h2>
        <p style={{ color: "#64748b", marginBottom: 24 }}>{error && tr(error)}</p>
        <button onClick={() => navigate("/")} style={{ padding: "10px 24px", background: SKY, color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 600 }}>{tr("Retour")}</button>
      </div>
    </div>
  );

  const stats = data?.stats || {};
  const trips = data?.trips || [];

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", color: "#0f172a", minHeight: "100vh" }}>
      <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes fadeUp{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}
        .vn-link{color:#334155;font-weight:500;font-size:14px;cursor:pointer;padding:6px 4px;border:none;background:none;border-bottom:2px solid transparent;transition:all 0.2s;}
        .vn-link:hover{color:#0f172a;border-bottom-color:${SKY};}
        .trip-card{transition:all 0.22s;} .trip-card:hover{transform:translateY(-3px);box-shadow:0 8px 28px rgba(2,132,199,0.12) !important;}
        @media(max-width:768px){.hero-t{font-size:26px !important}.stats-g{grid-template-columns:1fr 1fr !important}.trip-g{grid-template-columns:1fr 1fr !important}}
        @media(max-width:480px){.trip-g{grid-template-columns:1fr !important}}
      `}</style>

      {/* TOP BAR */}
      <div style={{ background: "#f8fafc", color: "#64748b", borderBottom: "1px solid #e2e8f0", fontSize: 12, padding: "6px 0" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 20px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
            {co.phone   && <span>📞 {co.phone}</span>}
            {co.email   && <span>✉ {co.email}</span>}
            {co.address && <span>📍 {co.address}</span>}
          </div>
        </div>
      </div>

      {/* NAVBAR */}
      <nav style={{ background: "white", borderBottom: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(15,23,42,0.06)", position: "sticky", top: 0, zIndex: 100 }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 20px", display: "flex", alignItems: "center", justifyContent: "space-between", height: 64 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <BoutonRetour forme="sombre" secours="/" className="-ml-3 -mr-2" />
            <div style={{ width: 42, height: 42, borderRadius: 10, background: "white", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <LogoEtablissement src={co.logo_url} name={co.name} fontSize={22} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 17, color: "#0f172a" }}>{co.name}</div>
              <div style={{ fontSize: 10, color: "#64748b", fontFamily: "monospace" }}>{tr("Transport")}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 20 }}>
            {[["Accueil","hero"],["Trajets","trips"],["Contact","contact"]].map(([lbl,id]) => (
              <button key={id} className="vn-link" onClick={() => scrollTo(id)}>{tr(lbl)}</button>
            ))}
          </div>
        </div>
      </nav>

      {/* PHOTO DE COUVERTURE (ajoutée depuis l'Espace Pro) */}
      <CouverturePhotoSite photos={photos} nom={co?.name} />

      {/* HERO */}
      <section id="hero" style={{ background: "white", padding: "80px 20px 100px", textAlign: "center", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "relative", zIndex: 1, maxWidth: 700, margin: "0 auto", animation: "fadeUp 0.6s ease" }}>
          <div style={{ width: 88, height: 88, borderRadius: 22, background: "white", margin: "0 auto 24px", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", border: "1px solid #e2e8f0" }}>
            <LogoEtablissement src={co.logo_url} name={co.name} fontSize={46} />
          </div>
          <h1 className="hero-t" style={{ fontSize: 40, fontWeight: 800, color: "#0f172a", margin: "0 0 16px", lineHeight: 1.2 }}>{co.name}</h1>
          <p style={{ fontSize: 17, color: "#334155", marginBottom: 36, lineHeight: 1.65, maxWidth: 560, margin: "0 auto 36px" }}>
            {co.description || tr("Des voyages confortables et sécurisés à travers toute la région. Réservez votre place et partez en toute sérénité.")}
          </p>
          <div style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={() => scrollTo("trips")} style={{ background: SKY, color: "white", border: "none", borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer", boxShadow: "0 4px 14px rgba(15,23,42,0.12)" }}>
              {tr("Voir les trajets")}
            </button>
            <button onClick={() => scrollTo("contact")} style={{ background: "white", color: SKY, border: `1.5px solid ${SKY}`, borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
              {tr("Réserver")}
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
            { icon: "🚌", val: `${stats.vehicles || 0}`, label: "Véhicules" },
            { icon: "👨‍✈️", val: `${stats.drivers || 0}`, label: "Chauffeurs qualifiés" },
            { icon: "🗺️", val: `${stats.trips || 0}`, label: "Trajets à venir" },
            { icon: "✅", val: tr("Sécurisé"), label: "Voyages certifiés" },
          ].filter(s => String(s.val) !== "0").map((s, i) => (
            <div key={i} style={{ flex: "1 1 140px", maxWidth: 260, boxSizing: "border-box", background: "white", borderRadius: 14, padding: "20px 16px", textAlign: "center", boxShadow: "0 8px 32px rgba(0,0,0,0.1)", border: "1px solid #f1f5f9" }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>{s.icon}</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: SKY, marginBottom: 4 }}>{s.val}</div>
              <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>{tr(s.label)}</div>
            </div>
          ))}
        </div>
      </section>

      {/* TRAJETS */}
      <section id="trips" style={{ background: "#f8fafc", padding: "60px 20px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: 40 }}>
            <span style={{ background: `${SKY}18`, color: SKY, padding: "4px 14px", borderRadius: 20, fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>{tr("Prochains départs")}</span>
            <h2 style={{ fontSize: 32, fontWeight: 800, margin: "12px 0 12px", color: "#0f172a" }}>{tr("Trajets Disponibles")}</h2>
          </div>
          {trips.length === 0 ? (
            <div style={{ textAlign: "center", color: "#94a3b8", padding: "60px 0" }}>
              <div style={{ fontSize: 48, marginBottom: 12 }}>🚌</div>
              {tr("Aucun trajet programmé pour l'instant. Contactez-nous.")}
            </div>
          ) : (
            <div className="trip-g" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 20 }}>
              {trips.map((t, i) => (
                <div key={i} className="trip-card" style={{ background: "white", borderRadius: 16, padding: "22px", border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 15, color: "#0f172a" }}>{t.lieu_depart}</div>
                      <div style={{ fontSize: 11, color: "#94a3b8" }}>{tr("Départ")}</div>
                    </div>
                    <div style={{ fontSize: 20 }}>→</div>
                    <div style={{ flex: 1, textAlign: "right" }}>
                      <div style={{ fontWeight: 700, fontSize: 15, color: "#0f172a" }}>{t.lieu_arrivee}</div>
                      <div style={{ fontSize: 11, color: "#94a3b8" }}>{tr("Arrivée")}</div>
                    </div>
                  </div>
                  <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <span style={{ fontSize: 13, color: "#64748b" }}>📅 {fmtDate(t.date_depart)}</span>
                      {t.heure_depart && <span style={{ fontSize: 13, color: "#64748b" }}>⏰ {t.heure_depart}</span>}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 16, fontWeight: 800, color: SKY }}>{fmtMoney(+t.prix)}</span>
                      {t.places_restantes !== null && t.places_restantes !== undefined && (
                        <span style={{ fontSize: 11, color: t.places_restantes > 0 ? "#1a8f1a" : "#dc2626", fontWeight: 700 }}>
                          {t.places_restantes > 0 ? tr("{n} places", { n: t.places_restantes }) : tr("Complet")}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* CONTACT */}
      <section id="contact" style={{ background: "white", padding: "60px 20px" }}>
        <div style={{ maxWidth: 780, margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: 40 }}>
            <h2 style={{ fontSize: 30, fontWeight: 800, color: "#0f172a" }}>{tr("Réserver votre place")}</h2>
          </div>
          <div className="grille-contacts" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 24, marginBottom: 32 }}>
            {[
              { icon: "📞", label: "Téléphone", val: co.phone || tr("Après rendez-vous accepté") },
              { icon: "✉️", label: "Email", val: co.email || tr("Après rendez-vous accepté") },
              { icon: "📍", label: "Gare/Bureau", val: co.address || tr("Non renseignée") },
            ].map((item, i) => (
              <div key={i} style={{ textAlign: "center", padding: "28px 20px", border: "1px solid #e2e8f0", borderRadius: 16, background: "#f8fafc" }}>
                <div style={{ fontSize: 36, marginBottom: 12 }}>{item.icon}</div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>{tr(item.label)}</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#0f172a" }}>{item.val}</div>
              </div>
            ))}
          </div>
          <div style={{ textAlign: "center" }}>
              <EcrireAuSite tenantCode={tenantCode!} nomEtablissement={co.name} couleur={SKY} objet={trHors("Réservation de place")}
                messageInitial={tr("Bonjour, je souhaite réserver une place pour un trajet.")}
                style={{ background: SKY, color: "white", border: "none", borderRadius: 12, padding: "14px 36px", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
                {tr("✉️ Réserver une place")}
              </EcrireAuSite>
            </div>
        </div>
      </section>

      <GalerieVitrine photos={photos} couleur="#0284c7" />

      <ProPublicationsWidget tenantCode={tenantCode!} accentColor="#0284c7" accentDark="#0c4a6e" />

      {/* FOOTER */}
      <AvisVerifies tenantCode={tenantCode} />

      <footer style={{ background: "#f8fafc", color: "#64748b", borderTop: "1px solid #e2e8f0", padding: "32px 20px", textAlign: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 16, color: "#0f172a", marginBottom: 8 }}>{co.name}</div>
        <p style={{ fontSize: 12, margin: "0 0 8px" }}>{tr("Transport & Voyages")}</p>
        <div style={{ borderTop: "1px solid #e2e8f0", marginTop: 16, paddingTop: 16, fontSize: 11 }}>
          <button onClick={() => navigate("/")} style={{ marginLeft: 16, color: "#64748b", background: "none", border: "none", cursor: "pointer", fontSize: 11, textDecoration: "underline" }}><img src="/logo-moftal.svg" alt="" style={{ width: 14, height: 14, verticalAlign: "middle", marginRight: 5, background: "white", borderRadius: 4, padding: 1 }} />{tr("Retour à la plateforme")}</button>
        </div>
      </footer>
    </div>
  );
}
