import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { config } from "../config/api";
import { getSessionUser, isMasterAdmin } from "../utils/auth";
import { ModifierLienPublicite, ModifierAnnonce, type TextesAnnonce } from "../components/ChoixLienPublicite"
import { annonceModifiable } from "../utils/destinationsPublicite";

interface Publicite {
  id: string;
  numero_h: string;
  nom: string;
  image_url?: string | null;
  lien?: string;
  titre?: string;
  description?: string;
  bouton_texte?: string;
  statut: "en_attente" | "approuve" | "refuse";
  raison_refus?: string;
  expire_le?: string;
  is_active: boolean;
  /** Booléen, ou « t » selon la façon dont la base le renvoie */
  en_ligne?: boolean | string;
  created_at: string;
}

const API_ORIGIN = (config.API_BASE_URL || "").replace(/\/api\/?$/, "") || "";

export default function AdminPublicites() {
  const { tr } = useTraduction()
  const navigate = useNavigate();
  const API = (config.API_BASE_URL || "http://localhost:5002/api");
  const token = localStorage.getItem("token");
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  // Seul l'admin principal peut changer la page d'une annonce (comme le serveur).
  const adminPrincipal = isMasterAdmin(getSessionUser());

  async function enregistrerTextes(id: string, textes: TextesAnnonce): Promise<string | null> {
    try {
      const res = await fetch(`${API}/publicites/${id}/textes`, { method: "PATCH", headers, body: JSON.stringify(textes) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) return d.message || "L'annonce n'a pas été enregistrée. Réessayez.";
      const maj = (l: Publicite[]) => l.map(p => (p.id === id ? { ...p, ...d.publicite } : p));
      setToutes(maj);
      setEnAttente(maj);
      return null;
    } catch {
      return "Erreur de connexion : l'annonce n'a pas été enregistrée.";
    }
  }

  async function enregistrerLien(id: string, lien: string): Promise<string | null> {
    try {
      const res = await fetch(`${API}/publicites/${id}/lien`, { method: "PATCH", headers, body: JSON.stringify({ lien }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) return d.message || "Le lien n'a pas été enregistré. Réessayez.";
      const maj = (l: Publicite[]) => l.map(p => (p.id === id ? { ...p, lien: d.lien || undefined } : p));
      setToutes(maj);
      setEnAttente(maj);
      return null;
    } catch {
      return "Erreur de connexion : le lien n'a pas été enregistré.";
    }
  }

  const [tab, setTab] = useState<"attente" | "toutes">("attente");
  const [enAttente, setEnAttente] = useState<Publicite[]>([]);
  const [toutes, setToutes] = useState<Publicite[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    chargerTout();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, []);

  async function chargerTout() {
    setLoading(true);
    setError(null);
    try {
      const [r1, r2] = await Promise.all([
        fetch(`${API}/publicites/admin/en-attente`, { headers }),
        fetch(`${API}/publicites/admin/toutes`, { headers }),
      ]);
      const d1 = await r1.json();
      const d2 = await r2.json();
      if (d1.success) setEnAttente(d1.publicites);
      else setError(trHors(d1.message || "Impossible de charger les publicités en attente."));
      if (d2.success) setToutes(d2.publicites);
      else setError(prev => prev || d2.message || "Impossible de charger les publicités.");
    } catch {
      setError(tr("Erreur de connexion au serveur."));
    } finally {
      setLoading(false);
    }
  }

  async function approuver(id: string) {
    setBusyId(id);
    try {
      const res = await fetch(`${API}/publicites/admin/${id}/approuver`, { method: "POST", headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) alert(trHors(data.message || "L'approbation a échoué. Réessayez."));
      chargerTout();
    } catch {
      alert(tr("L'approbation a échoué : vérifiez votre connexion."));
    } finally {
      setBusyId(null);
    }
  }

  async function refuser(id: string) {
    const raison = prompt(trHors("Raison du refus (optionnel) :")) || "";
    setBusyId(id);
    try {
      const res = await fetch(`${API}/publicites/admin/${id}/refuser`, {
        method: "POST",
        headers,
        body: JSON.stringify({ raison }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) alert(trHors(data.message || "Le refus n'a pas été enregistré. Réessayez."));
      chargerTout();
    } catch {
      alert(tr("Le refus n'a pas été enregistré : vérifiez votre connexion."));
    } finally {
      setBusyId(null);
    }
  }

  const imgUrl = (path: string) => (path.startsWith("http") ? path : `${API_ORIGIN}${path}`);

  const STATUT_LABEL: Record<string, { label: string; bg: string; text: string }> = {
    en_attente: { label: "⏳ En attente", bg: "bg-amber-100", text: "text-amber-700" },
    approuve:   { label: "✅ Approuvée",  bg: "bg-green-100", text: "text-green-700" },
    refuse:     { label: "❌ Refusée",    bg: "bg-red-100",   text: "text-red-700" },
  };

  const liste = tab === "attente" ? enAttente : toutes;

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-gradient-to-r from-emerald-700 to-emerald-900 text-white px-6 py-5 flex items-center gap-4">
        <button onClick={() => navigate("/admin")} className="text-white/80 hover:text-white transition-colors whitespace-nowrap shrink-0">
          {tr("← Retour Admin")}
        </button>
        <div>
          <h1 className="text-2xl font-bold">{tr("📣 Publicités — Approbation")}</h1>
          <p className="text-emerald-200 text-sm mt-0.5">
            {tr("Approuvez ou refusez les publicités proposées avant qu'elles puissent être payées")}
          </p>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3">
            ⚠️ {trHors(error)}
          </div>
        )}

        {/* Onglets */}
        <div className="flex rounded-xl overflow-hidden border border-gray-200 bg-white shadow-sm w-fit">
          <button onClick={() => setTab("attente")}
            className={`px-5 py-2.5 text-sm font-bold transition-all ${tab === "attente" ? "bg-emerald-600 text-white" : "text-gray-500 hover:text-gray-700"}`}>
            {tr("⏳ En attente")}{" "}{enAttente.length > 0 && `(${enAttente.length})`}
          </button>
          <button onClick={() => setTab("toutes")}
            className={`px-5 py-2.5 text-sm font-bold transition-all ${tab === "toutes" ? "bg-emerald-600 text-white" : "text-gray-500 hover:text-gray-700"}`}>
            {tr("📋 Toutes")}
          </button>
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-2 border-emerald-200 border-t-emerald-600 rounded-full animate-spin" />
          </div>
        ) : liste.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center text-gray-400">
            <p className="text-3xl mb-3">📭</p>
            <p className="font-semibold">
              {tab === "attente" ? tr("Aucune publicité en attente.") : tr("Aucune publicité pour l'instant.")}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {liste.map(p => {
              const info = STATUT_LABEL[p.statut] || STATUT_LABEL.en_attente;
              const enLigne = p.is_active && (p.en_ligne === true || p.en_ligne === "t");
              return (
                <div key={p.id} className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
                  {p.image_url
                    ? <img src={imgUrl(p.image_url)} alt="" className="w-full h-40 object-cover bg-gray-100" />
                    : <div className="w-full h-40 bg-gray-100 flex items-center justify-center text-gray-400 text-sm">{tr("Sans image")}</div>}
                  <div className="p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${enLigne ? "bg-green-100 text-green-700" : info.bg + " " + info.text}`}>
                        {enLigne ? tr("🟢 En ligne") : tr(info.label)}
                      </span>
                    </div>
                    {p.titre && <p className="text-sm font-bold text-gray-900">{p.titre}</p>}
                    {p.description && <p className="text-xs text-gray-500 mt-0.5">{p.description}</p>}
                    <p className="text-sm font-semibold text-gray-800 mt-1">{p.nom || p.numero_h}</p>
                    <p className="text-xs text-gray-400">{p.numero_h}</p>
                    {p.bouton_texte && <p className="text-xs text-gray-400 mt-0.5">{tr("Bouton : «")}{" "}{p.bouton_texte} »</p>}
                    {p.lien && !adminPrincipal && <p className="text-xs text-blue-500 truncate mt-0.5">🔗 {p.lien}</p>}
                    {adminPrincipal && p.statut !== "refuse" && (annonceModifiable(p.created_at)
                      ? <ModifierAnnonce pub={p} enregistrer={enregistrerTextes} />
                      : <ModifierLienPublicite pub={p} enregistrer={enregistrerLien} />)}
                    {p.statut === "refuse" && p.raison_refus && (
                      <p className="text-xs text-red-500 mt-1">{tr("Raison :")}{" "}{p.raison_refus}</p>
                    )}
                    {p.statut === "en_attente" && (
                      <div className="flex flex-wrap gap-2 mt-3">
                        <button
                          onClick={() => approuver(p.id)}
                          disabled={busyId === p.id}
                          className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold disabled:opacity-50 transition-colors"
                        >
                          {tr("Approuver")}
                        </button>
                        <button
                          onClick={() => refuser(p.id)}
                          disabled={busyId === p.id}
                          className="flex-1 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-semibold disabled:opacity-50 transition-colors"
                        >
                          {tr("Refuser")}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
