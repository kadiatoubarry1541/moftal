import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { config } from "../config/api";
import ProPublicationsWidget from "../components/ProPublicationsWidget";
import LogoEtablissement from "../components/LogoEtablissement";
import { CouverturePhotoSite, GalerieVitrine } from "../components/PhotosVitrine";
import { usePhotosSite } from "../utils/photosSite";
import { useTraduction } from "../i18n/traduction";
import type { EtablissementPublic } from "../types/vitrine";
import type { AvisPatient, Personnel } from "../types/clinique";
import BoutonRetour from "../components/BoutonRetour";

const API_BASE = config.API_BASE_URL || "http://localhost:5002/api";

const TEAL = "#1a8f1a";
const TEAL_DARK = "#156315";
const TEAL_LIGHT = "#14b8a6";

const SERVICES_ICONS: Record<string, string> = {
  "Médecine générale": "🩺",
  "Chirurgie": "🔪",
  "Maternité": "👶",
  "Pédiatrie": "🧒",
  "Ophtalmologie": "👁️",
  "Gynécologie": "💊",
  "Urgences": "🚨",
  "Radiologie": "🔬",
  "Cardiologie": "❤️",
  "Neurologie": "🧠",
  "Dermatologie": "🌿",
  "Orthopédie": "🦴",
  "Oncologie": "🎗️",
};

function getServiceIcon(service: string) {
  return SERVICES_ICONS[service] || "🏥";
}

function getInitials(nom: string, prenom: string) {
  return `${(prenom || "").charAt(0)}${(nom || "").charAt(0)}`.toUpperCase();
}

export default function CliniqueVitrine() {
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const photos = usePhotosSite(tenantCode);
  const navigate = useNavigate();
  const { tr } = useTraduction();
  const [clinic, setClinic] = useState<EtablissementPublic | null>(null);
  const [staff, setStaff] = useState<Personnel[]>([]);
  const [services, setServices] = useState<string[]>([]);
  const [hasPharmacy, setHasPharmacy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isPatient, setIsPatient] = useState<boolean | null>(null);
  const [, setMobileMenuOpen] = useState(false);
  const [quickForm, setQuickForm] = useState({ nom: "", telephone: "", service: "", date_souhaitee: "", motif: "" });
  const [quickSending, setQuickSending] = useState(false);
  const [quickSent, setQuickSent] = useState(false);
  const [quickError, setQuickError] = useState("");
  const [reviews, setReviews] = useState<AvisPatient[]>([]);
  const [reviewStats, setReviewStats] = useState<{ moyenne: number; total: number }>({ moyenne: 0, total: 0 });

  const isLoggedIn = !!localStorage.getItem("token");

  useEffect(() => {
    const code = tenantCode!;
    Promise.all([
      fetch(`${API_BASE}/clinic-public/${code}`).then(r => r.json()),
      fetch(`${API_BASE}/clinic-public/${code}/staff`).then(r => r.json()),
      fetch(`${API_BASE}/clinic-public/${code}/services`).then(r => r.json()),
      fetch(`${API_BASE}/clinic-public/${code}/pharmacy-status`).then(r => r.json()),
      fetch(`${API_BASE}/clinic-public/${code}/reviews`).then(r => r.json()),
    ]).then(([c, s, sv, ph, rv]) => {
      if (c.success) setClinic(c.clinic);
      else setError((c.message || "Clinique introuvable"));
      if (s.success) setStaff(s.staff);
      if (sv.success) setServices(sv.services);
      if (ph.success) setHasPharmacy(ph.hasPharmacy);
      if (rv.success) { setReviews(rv.reviews); setReviewStats({ moyenne: rv.moyenne, total: rv.total }); }
    }).catch(() => setError(("Impossible de charger la clinique.")))
      .finally(() => setLoading(false));
  }, [tenantCode]);

  useEffect(() => {
    if (!isLoggedIn || !tenantCode) return;
    const token = localStorage.getItem("token");
    fetch(`${API_BASE}/clinic-public/${tenantCode}/my-portal`, {
      headers: { Authorization: `Bearer ${token}` }
    }).then(r => r.json()).then(d => {
      setIsPatient(d.success === true);
    }).catch(() => setIsPatient(false));
  }, [isLoggedIn, tenantCode]);

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
    setMobileMenuOpen(false);
  };

  const submitQuickRequest = async () => {
    if (!quickForm.nom.trim() || !quickForm.telephone.trim()) { setQuickError(tr("Nom et téléphone sont obligatoires.")); return; }
    setQuickError("");
    setQuickSending(true);
    try {
      const r = await fetch(`${API_BASE}/clinic-public/${tenantCode}/quick-request`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(quickForm)
      });
      const d = await r.json();
      if (d.success) { setQuickSent(true); }
      else setQuickError(tr(d.message || "Erreur lors de l'envoi."));
    } catch { setQuickError(tr("Impossible de joindre le serveur.")); }
    finally { setQuickSending(false); }
  };

  if (loading) return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "white" }}>
      <BoutonRetour forme="sombre" secours="/" className="absolute top-3 left-2" />
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 48, height: 48, border: `3px solid #e2e8f0`, borderTopColor: TEAL, borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 16px" }} />
        <p style={{ color: "#334155", fontSize: 14, fontWeight: 600 }}>{tr("Chargement en cours...")}</p>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    </div>
  );

  if (error || !clinic) return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "#f8fafc" }}>
      <BoutonRetour forme="sombre" secours="/" className="absolute top-3 left-2" />
      <div style={{ textAlign: "center", maxWidth: 400, padding: "0 24px" }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>🏥</div>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>{tr("Clinique introuvable")}</h2>
        <p style={{ color: "#64748b", marginBottom: 24 }}>{error ? tr(error) : tr("Cette clinique n'existe pas ou n'est pas disponible.")}</p>
        <button onClick={() => navigate("/")} style={{ padding: "10px 24px", background: TEAL, color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 600, fontSize: 14 }}>
          {tr("Retour à l'accueil")}
        </button>
      </div>
    </div>
  );

  const doctors = staff.filter(s => s.role === "Médecin" || s.role === "Spécialiste");

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", color: "#0f172a", minHeight: "100vh" }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg) } }
        @keyframes fadeUp { from { opacity: 0; transform: translateY(24px) } to { opacity: 1; transform: translateY(0) } }
        .vitrine-nav-link { color: #334155; font-weight: 500; font-size: 14px; cursor: pointer; padding: 6px 4px; border-bottom: 2px solid transparent; transition: all 0.2s; background: none; border: none; }
        .vitrine-nav-link:hover { color: #0f172a; border-bottom-color: ${TEAL}; }
        .service-card:hover { transform: translateY(-4px); box-shadow: 0 12px 32px rgba(13,148,136,0.15) !important; }
        .doctor-card:hover { transform: translateY(-3px); box-shadow: 0 8px 24px rgba(0,0,0,0.1) !important; }
        .service-card, .doctor-card { transition: all 0.25s ease; }
        @media (max-width: 768px) {
          .hero-title { font-size: 28px !important; }
          .hero-subtitle { font-size: 15px !important; }
          .hero-buttons { flex-direction: column !important; align-items: center !important; }
          .services-grid { grid-template-columns: 1fr 1fr !important; }
          .doctors-grid { grid-template-columns: 1fr 1fr !important; }
          .stats-grid { grid-template-columns: 1fr 1fr !important; }
        }
        @media (max-width: 480px) {
          .services-grid { grid-template-columns: 1fr !important; }
          .doctors-grid { grid-template-columns: 1fr !important; }
          .stats-grid { grid-template-columns: 1fr 1fr !important; }
        }
      `}</style>

      {/* ── BARRE TOP ─────────────────────────────────────────────────────────── */}
      <div style={{ background: "#f8fafc", color: "#334155", fontSize: 12, padding: "6px 0", borderBottom: "1px solid #e2e8f0" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 20px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
            {clinic.phone && <span>📞 {clinic.phone}</span>}
            {clinic.email && <span>✉ {clinic.email}</span>}
            {clinic.address && <span>📍 {clinic.address}</span>}
            {clinic.horaires && <span>🕐 {clinic.horaires}</span>}
          </div>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            {clinic.phone_urgence && (
              <a href={`tel:${clinic.phone_urgence}`}
                style={{ background: "#ef4444", color: "white", borderRadius: 6, padding: "3px 12px", fontSize: 11, cursor: "pointer", fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}>
                {tr("🚨 Urgence 24/7")}
              </a>
            )}
            {!isLoggedIn && (
              <button onClick={() => navigate("/login-membre", { state: { from: `/clinique/${tenantCode}/espace-patient` } })}
                style={{ background: "white", color: TEAL, border: `1.5px solid ${TEAL}`, borderRadius: 6, padding: "3px 12px", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>
                {tr("Se connecter")}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── NAVBAR PRINCIPALE ─────────────────────────────────────────────────── */}
      <nav style={{ background: "white", borderBottom: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(15,23,42,0.06)", position: "sticky", top: 0, zIndex: 100 }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 20px", display: "flex", alignItems: "center", justifyContent: "space-between", height: 64 }}>
          {/* Logo + Nom */}
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <BoutonRetour forme="sombre" secours="/" className="-ml-3 -mr-2" />
            <div style={{ width: 42, height: 42, borderRadius: 10, background: "white", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <LogoEtablissement src={clinic.logo_url} name={clinic.name} fontSize={22} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 17, color: "#0f172a", lineHeight: 1.1 }}>{clinic.name}</div>
              <div style={{ fontSize: 10, color: "#64748b", fontFamily: "monospace" }}>{tr("Centre Médical")}</div>
            </div>
          </div>

          {/* Navigation desktop */}
          <div style={{ display: "flex", gap: 24, alignItems: "center" }}>
            <div style={{ display: "flex", gap: 20 }} className="nav-links">
              {[["Accueil", "hero"], ["Services", "services"], ["Médecins", "doctors"], ["Contact", "contact"]].map(([label, id]) => (
                <button key={id} className="vitrine-nav-link" onClick={() => scrollTo(id)}>{tr(label)}</button>
              ))}
            </div>
            {isLoggedIn && isPatient === true && (
              <button onClick={() => navigate(`/clinique/${tenantCode}/espace-patient`)}
                style={{ background: TEAL, color: "white", border: "none", borderRadius: 8, padding: "8px 18px", fontWeight: 700, fontSize: 13, cursor: "pointer", boxShadow: "0 2px 8px rgba(15,23,42,0.12)" }}>
                {tr("Mon Espace Patient")}
              </button>
            )}
            {isLoggedIn && isPatient === false && (
              <div style={{ fontSize: 11, color: "#64748b", fontStyle: "italic" }}>{tr("Non enregistré")}</div>
            )}
            {!isLoggedIn && (
              <button onClick={() => navigate("/login-membre", { state: { from: `/clinique/${tenantCode}/espace-patient` } })}
                style={{ background: "white", color: TEAL, border: `1.5px solid ${TEAL}`, borderRadius: 8, padding: "8px 18px", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
                {tr("Espace Patient")}
              </button>
            )}
          </div>
        </div>
      </nav>

      {/* PHOTO DE COUVERTURE (ajoutée depuis l'Espace Pro) */}
      <CouverturePhotoSite photos={photos} nom={clinic?.name} />

      {/* ── HERO ──────────────────────────────────────────────────────────────── */}
      <section id="hero" style={{ background: "white", padding: "80px 20px 100px", textAlign: "center", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "relative", zIndex: 1, maxWidth: 700, margin: "0 auto", animation: "fadeUp 0.6s ease" }}>
          <div style={{ width: 80, height: 80, borderRadius: 20, background: "white", margin: "0 auto 24px", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", border: "1px solid #e2e8f0" }}>
            <LogoEtablissement src={clinic.logo_url} name={clinic.name} fontSize={42} />
          </div>
          <h1 className="hero-title" style={{ fontSize: 40, fontWeight: 800, color: "#0f172a", margin: "0 0 16px", lineHeight: 1.2 }}>
            {clinic.name}
          </h1>
          <p className="hero-subtitle" style={{ fontSize: 18, color: "#334155", marginBottom: 32, lineHeight: 1.6 }}>
            {clinic.description || tr("Votre santé est notre priorité. Des soins de qualité avec une équipe médicale expérimentée.")}
          </p>
          <div className="hero-buttons" style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={() => scrollTo("services")}
              style={{ background: TEAL, color: "white", border: "none", borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer", boxShadow: "0 4px 14px rgba(15,23,42,0.12)" }}>
              {tr("Nos Services")}
            </button>
            {isLoggedIn && isPatient === true ? (
              <button onClick={() => navigate(`/clinique/${tenantCode}/espace-patient`)}
                style={{ background: "white", color: TEAL, border: `1.5px solid ${TEAL}`, borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
                {tr("Mon Espace Patient")}
              </button>
            ) : (
              <button onClick={() => scrollTo("contact")}
                style={{ background: "white", color: TEAL, border: `1.5px solid ${TEAL}`, borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
                {tr("Nous Contacter")}
              </button>
            )}
          </div>
        </div>
        {/* Vague décorative */}
        <div style={{ position: "absolute", bottom: -1, left: 0, right: 0 }}>
          <svg viewBox="0 0 1440 60" fill="white" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" style={{ display: "block", width: "100%", height: 60 }}>
            <path d="M0,30 C360,60 1080,0 1440,30 L1440,60 L0,60 Z" />
          </svg>
        </div>
      </section>

      {/* ── STATS ─────────────────────────────────────────────────────────────── */}
      <section style={{ background: "white", padding: "0 20px 48px" }}>
        <div className="stats-grid" style={{ maxWidth: 1100, margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 20, transform: "translateY(-30px)" }}>
          {[
            { icon: "👨‍⚕️", val: `${doctors.length}+`, label: tr("Médecins spécialistes") },
            { icon: "🏥", val: `${services.length}+`, label: tr("Services médicaux") },
            { icon: "⏰", val: tr("7j/7"), label: tr("Disponibilité") },
            reviewStats.total > 0
              ? { icon: "🌟", val: `${reviewStats.moyenne}/5`, label: tr("{n} avis patients", { n: reviewStats.total }) }
              : { icon: "🌟", val: tr("Excellence"), label: tr("Soins de qualité") },
          ].map((s, i) => (
            <div key={i} style={{ background: "white", borderRadius: 14, padding: "20px 16px", textAlign: "center", boxShadow: "0 8px 32px rgba(0,0,0,0.1)", border: "1px solid #f1f5f9" }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>{s.icon}</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: TEAL, marginBottom: 4 }}>{s.val}</div>
              <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ── SERVICES ──────────────────────────────────────────────────────────── */}
      <section id="services" style={{ background: "#f8fafc", padding: "60px 20px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: 48 }}>
            <span style={{ background: `${TEAL}18`, color: TEAL, padding: "4px 14px", borderRadius: 20, fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>{tr("Nos Spécialités")}</span>
            <h2 style={{ fontSize: 32, fontWeight: 800, margin: "12px 0 12px", color: "#0f172a" }}>{tr("Nos Services Médicaux")}</h2>
            <p style={{ color: "#64748b", fontSize: 15, maxWidth: 500, margin: "0 auto" }}>{tr("Une équipe pluridisciplinaire pour prendre soin de vous à chaque étape de votre vie.")}</p>
          </div>

          {services.length === 0 ? (
            <div style={{ textAlign: "center", color: "#94a3b8", padding: "40px 0", fontSize: 14 }}>{tr("Aucun service encore affiché. Revenez bientôt !")}</div>
          ) : (
            <div className="services-grid" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 20 }}>
              {services.map((svc, i) => {
                const doctors_for_service = staff.filter(s => s.service === svc && (s.role === "Médecin" || s.role === "Spécialiste"));
                return (
                  <div key={i} className="service-card" style={{ background: "white", borderRadius: 16, padding: "28px 24px", border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.05)", cursor: "default" }}>
                    <div style={{ width: 56, height: 56, borderRadius: 14, background: `${TEAL}12`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28, marginBottom: 16 }}>
                      {getServiceIcon(svc)}
                    </div>
                    <h3 style={{ fontSize: 16, fontWeight: 700, color: "#0f172a", margin: "0 0 8px" }}>{svc}</h3>
                    {doctors_for_service.length > 0 && (
                      <p style={{ fontSize: 12, color: "#64748b", margin: 0 }}>
                        {doctors_for_service.map(d => tr("Dr. {prenom} {nom}", { prenom: d.prenom, nom: d.nom })).join(", ")}
                      </p>
                    )}
                    <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 4, color: TEAL, fontSize: 12, fontWeight: 600 }}>
                      <svg width="12" height="12" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                      {tr("Disponible")}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ── MÉDECINS ──────────────────────────────────────────────────────────── */}
      {doctors.length > 0 && (
        <section id="doctors" style={{ background: "white", padding: "60px 20px" }}>
          <div style={{ maxWidth: 1100, margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: 48 }}>
              <span style={{ background: `${TEAL}18`, color: TEAL, padding: "4px 14px", borderRadius: 20, fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>{tr("L'équipe")}</span>
              <h2 style={{ fontSize: 32, fontWeight: 800, margin: "12px 0 12px", color: "#0f172a" }}>{tr("Nos Médecins")}</h2>
              <p style={{ color: "#64748b", fontSize: 15 }}>{tr("Des professionnels de santé qualifiés et dévoués à votre bien-être.")}</p>
            </div>
            <div className="doctors-grid" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 20 }}>
              {doctors.map((d, i) => (
                <div key={i} className="doctor-card" style={{ background: "white", borderRadius: 16, padding: "28px 20px", textAlign: "center", border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>
                  <div style={{ width: 72, height: 72, borderRadius: "50%", background: `linear-gradient(135deg,${TEAL},${TEAL_LIGHT})`, margin: "0 auto 16px", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 24, fontWeight: 700 }}>
                    {getInitials(d.nom, d.prenom)}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 15, color: "#0f172a", marginBottom: 4 }}>{tr("Dr. {prenom} {nom}", { prenom: d.prenom, nom: d.nom })}</div>
                  <div style={{ fontSize: 12, color: TEAL, fontWeight: 600, marginBottom: 4 }}>{d.specialite || d.role}</div>
                  {d.service && <div style={{ fontSize: 11, color: "#94a3b8" }}>{d.service}</div>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── PHARMACIE — affichée seulement si la clinique a réellement alimenté
          son stock en Gestion Interne, pas un texte générique fixe ── */}
      {hasPharmacy && (
      <section style={{ background: "white", padding: "60px 20px", borderTop: "1px solid #f1f5f9" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 20, padding: "36px 40px", color: "#334155" }}>
            <div style={{ width: 72, height: 72, borderRadius: 18, background: "white", border: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40, flexShrink: 0 }}>💊</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: TEAL, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>{tr("Service inclus")}</div>
              <h2 style={{ fontSize: 24, fontWeight: 800, margin: "0 0 8px", color: "#0f172a" }}>{tr("Pharmacie intégrée")}</h2>
              <p style={{ fontSize: 14, color: "#334155", lineHeight: 1.6, margin: 0, maxWidth: 500 }}>
                {tr("Notre pharmacie dispose d'un stock complet de médicaments. Vos ordonnances sont traitées directement sur place — pas besoin de vous déplacer ailleurs.")}
              </p>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, flexShrink: 0 }}>
              {[
                "Médicaments prescrits disponibles sur place",
                "Traitement instantané de vos ordonnances",
                "Suivi en ligne de vos ordonnances",
              ].map((item, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                  <svg width="14" height="14" fill="none" stroke={TEAL} strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                  {tr(item)}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
      )}

      {/* ── POURQUOI NOUS ─────────────────────────────────────────────────────── */}
      <section style={{ background: "#f8fafc", padding: "60px 20px", color: "#0f172a" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", textAlign: "center" }}>
          <h2 style={{ fontSize: 30, fontWeight: 800, marginBottom: 12, color: "#0f172a" }}>{tr("Pourquoi nous choisir ?")}</h2>
          <p style={{ fontSize: 15, color: "#334155", marginBottom: 48, maxWidth: 500, margin: "0 auto 48px" }}>{tr("Nous combinons expertise médicale et technologie pour vous offrir les meilleurs soins.")}</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 24, maxWidth: 900, margin: "0 auto" }}>
            {(Array.isArray(clinic?.valeurs) && clinic.valeurs.length
              // Les valeurs écrites par la clinique (gestion → Mon site → Nos valeurs)
              ? clinic.valeurs.map((v, i) => ({ icon: ["⭐", "⚡", "🔒"][i] || "⭐", title: v.titre, desc: v.texte, propre: true }))
              : [
                { icon: "🏆", title: "Expertise reconnue", desc: "Des médecins diplômés et expérimentés dans leurs domaines respectifs.", propre: false },
                { icon: "⚡", title: "Prise en charge rapide", desc: "Des rendez-vous optimisés pour minimiser votre temps d'attente.", propre: false },
                { icon: "🔒", title: "Confidentialité totale", desc: "Vos données médicales sont protégées et strictement confidentielles.", propre: false },
              ]).map((item, i) => (
              <div key={i} style={{ background: "white", borderRadius: 16, padding: "28px 24px", border: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 36, marginBottom: 12 }}>{item.icon}</div>
                <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 8, color: "#0f172a" }}>{item.propre ? item.title : tr(item.title)}</h3>
                <p style={{ fontSize: 13, color: "#334155", lineHeight: 1.6, margin: 0 }}>{item.propre ? item.desc : tr(item.desc)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── ESPACE PATIENT CTA ────────────────────────────────────────────────── */}
      <section style={{ background: "white", padding: "60px 20px", textAlign: "center" }}>
        <div style={{ maxWidth: 600, margin: "0 auto" }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>📋</div>
          <h2 style={{ fontSize: 26, fontWeight: 800, color: "#0f172a", marginBottom: 12 }}>{tr("Espace Patient Numérique")}</h2>
          <p style={{ color: "#475569", fontSize: 15, lineHeight: 1.7, marginBottom: 32 }}>
            {isLoggedIn && isPatient === true
              ? tr("Bienvenue ! Consultez vos rendez-vous, ordonnances et dossiers médicaux directement en ligne.")
              : tr("Consultez vos rendez-vous, ordonnances et dossiers médicaux directement en ligne. Disponible pour les patients enregistrés à {nom}.", { nom: clinic.name })
            }
          </p>
          {isLoggedIn && isPatient === true && (
            <button onClick={() => navigate(`/clinique/${tenantCode}/espace-patient`)}
              style={{ background: TEAL, color: "white", border: "none", borderRadius: 12, padding: "14px 36px", fontWeight: 700, fontSize: 15, cursor: "pointer", boxShadow: `0 4px 20px ${TEAL}44` }}>
              {tr("Accéder à mon espace →")}
            </button>
          )}
          {isLoggedIn && isPatient === false && (
            <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 12, padding: "16px 24px", fontSize: 14, color: "#92400e" }}>
              {tr("Vous n'êtes pas encore enregistré dans cette clinique. Présentez-vous à l'accueil avec votre numéro Moftal pour vous inscrire.")}
            </div>
          )}
          {!isLoggedIn && (
            <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
              <button onClick={() => navigate("/login-membre", { state: { from: `/clinique/${tenantCode}/espace-patient` } })}
                style={{ background: TEAL, color: "white", border: "none", borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
                {tr("Se connecter")}
              </button>
              <button onClick={() => navigate("/vivant")}
                style={{ background: "white", color: TEAL, border: `1.5px solid ${TEAL}`, borderRadius: 12, padding: "14px 32px", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
                {tr("S'inscrire sur Moftal")}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* ── AVIS PATIENTS ─────────────────────────────────────────────────────── */}
      {reviews.length > 0 && (
        <section style={{ background: "#f8fafc", padding: "60px 20px" }}>
          <div style={{ maxWidth: 1000, margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: 40 }}>
              <h2 style={{ fontSize: 30, fontWeight: 800, color: "#0f172a", marginBottom: 8 }}>{tr("Avis de nos patients")}</h2>
              <p style={{ color: "#64748b", fontSize: 15 }}>{tr("Note moyenne : {moyenne}/5 sur {n} avis", { moyenne: reviewStats.moyenne, n: reviewStats.total })}</p>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 20 }} className="services-grid">
              {reviews.slice(0, 6).map((r, i) => (
                <div key={i} style={{ background: "white", borderRadius: 16, padding: "22px 20px", border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>
                  <div style={{ color: "#f59e0b", fontSize: 15, marginBottom: 8 }}>{"★".repeat(r.note)}{"☆".repeat(5 - r.note)}</div>
                  {r.commentaire && <p style={{ fontSize: 13, color: "#475569", lineHeight: 1.6, margin: "0 0 10px" }}>{r.commentaire}</p>}
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#0f172a" }}>{r.nom_patient || tr("Patient")}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── CONTACT ───────────────────────────────────────────────────────────── */}
      <section id="contact" style={{ background: "white", padding: "60px 20px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: 48 }}>
            <h2 style={{ fontSize: 30, fontWeight: 800, color: "#0f172a", marginBottom: 8 }}>{tr("Nous Contacter")}</h2>
            <p style={{ color: "#64748b", fontSize: 15 }}>{tr("Nos équipes sont disponibles pour répondre à vos questions.")}</p>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 24, maxWidth: 1000, margin: "0 auto" }} className="grille-contacts services-grid">
            {[
              { icon: "📞", label: "Téléphone", val: clinic.phone || tr("Après rendez-vous accepté") },
              { icon: "✉️", label: "Email", val: clinic.email || tr("Après rendez-vous accepté") },
              { icon: "📍", label: "Adresse", val: clinic.address || tr("Non renseignée"),
                extra: clinic.address ? (
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clinic.address)}`} target="_blank" rel="noopener noreferrer"
                    style={{ display: "inline-block", marginTop: 8, fontSize: 12, color: TEAL, fontWeight: 700, textDecoration: "none" }}>
                    {tr("🗺️ Voir sur la carte")}
                  </a>
                ) : null },
              { icon: "🕐", label: "Horaires", val: clinic.horaires || tr("Non renseignés") },
            ].map((item, i) => (
              <div key={i} style={{ textAlign: "center", padding: "28px 20px", border: "1px solid #e2e8f0", borderRadius: 16, background: "#f8fafc" }}>
                <div style={{ fontSize: 36, marginBottom: 12 }}>{item.icon}</div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>{tr(item.label)}</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#0f172a" }}>{item.val}</div>
                {"extra" in item && item.extra}
              </div>
            ))}
          </div>

          {/* ── Demande de RDV rapide, sans compte requis ── */}
          <div style={{ maxWidth: 560, margin: "48px auto 0", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 16, padding: "28px 28px" }}>
            <h3 style={{ fontSize: 18, fontWeight: 800, color: "#0f172a", margin: "0 0 6px" }}>{tr("📅 Demander un rendez-vous rapide")}</h3>
            <p style={{ fontSize: 13, color: "#475569", margin: "0 0 18px" }}>{tr("Pas encore patient ici ? Laissez vos coordonnées, la clinique vous recontacte pour confirmer.")}</p>
            {quickSent ? (
              <div style={{ textAlign: "center", padding: "20px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 8 }}>✅</div>
                <p style={{ fontSize: 14, color: TEAL_DARK, fontWeight: 700, margin: 0 }}>{tr("Demande envoyée !")}</p>
                <p style={{ fontSize: 13, color: "#64748b", marginTop: 4 }}>{tr("La clinique vous contactera prochainement au {telephone}.", { telephone: quickForm.telephone })}</p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <input placeholder={tr("Nom complet *")} value={quickForm.nom} onChange={e => setQuickForm(f => ({ ...f, nom: e.target.value }))}
                    style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 12px", fontSize: 13, outline: "none" }} />
                  <input placeholder={tr("Téléphone *")} value={quickForm.telephone} onChange={e => setQuickForm(f => ({ ...f, telephone: e.target.value }))}
                    style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 12px", fontSize: 13, outline: "none" }} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <select value={quickForm.service} onChange={e => setQuickForm(f => ({ ...f, service: e.target.value }))}
                    style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 12px", fontSize: 13, outline: "none", background: "white" }}>
                    <option value="">{tr("Service souhaité")}</option>
                    {services.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <input type="date" value={quickForm.date_souhaitee} onChange={e => setQuickForm(f => ({ ...f, date_souhaitee: e.target.value }))}
                    style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 12px", fontSize: 13, outline: "none" }} />
                </div>
                <textarea placeholder={tr("Motif (optionnel)")} value={quickForm.motif} onChange={e => setQuickForm(f => ({ ...f, motif: e.target.value }))}
                  style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 12px", fontSize: 13, outline: "none", height: 60, resize: "none" }} />
                {quickError && <p style={{ color: "#ef4444", fontSize: 12, margin: 0 }}>{quickError}</p>}
                <button onClick={submitQuickRequest} disabled={quickSending}
                  style={{ background: quickSending ? `${TEAL}88` : TEAL, color: "white", border: "none", borderRadius: 10, padding: "12px", fontWeight: 700, fontSize: 14, cursor: quickSending ? "not-allowed" : "pointer" }}>
                  {quickSending ? tr("Envoi...") : tr("Envoyer la demande")}
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      <GalerieVitrine photos={photos} couleur="#1a8f1a" />

      <ProPublicationsWidget tenantCode={tenantCode!} accentColor="#1a8f1a" accentDark="#14532d" />

      {/* ── FOOTER ────────────────────────────────────────────────────────────── */}
      <footer style={{ background: "#f8fafc", color: "#64748b", borderTop: "1px solid #e2e8f0", padding: "32px 20px", textAlign: "center" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: "white", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <LogoEtablissement src={clinic.logo_url} name={clinic.name} fontSize={18} />
            </div>
            <span style={{ fontWeight: 700, fontSize: 16, color: "#0f172a" }}>{clinic.name}</span>
          </div>
          <p style={{ fontSize: 12, margin: "0 0 8px" }}>{tr("Centre Médical")}</p>
          <div style={{ borderTop: "1px solid #e2e8f0", marginTop: 16, paddingTop: 16, fontSize: 11 }}>
            <button onClick={() => navigate("/")} style={{ marginLeft: 16, color: "#64748b", background: "none", border: "none", cursor: "pointer", fontSize: 11, textDecoration: "underline" }}>
              <img src="/logo-moftal.svg" alt="" style={{ width: 14, height: 14, verticalAlign: "middle", marginRight: 5, background: "white", borderRadius: 4, padding: 1 }} />{tr("Retour à la plateforme")}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
