import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { config } from "../config/api";

interface Audience {
  parJour: { jour: string; vues: number; visiteurs: number }[];
  pages: { page: string; vues: number }[];
  evenements: Record<string, number | null>;
}
const EVENEMENTS: [cle: string, nom: string][] = [
  ["inscriptions", "Inscriptions"], ["etablissements", "Établissements inscrits"], ["rendezVous", "Rendez-vous demandés"],
  ["commandes", "Commandes"], ["paiements", "Paiements réussis"],
];
const nombre = (n: number | null | undefined) => (n == null ? "indisponible" : n.toLocaleString("fr-FR"));
const jourCourt = (j: string) => new Date(`${j}T00:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });

function Carte({ nom, valeur }: { nom: string; valeur: number | null | undefined }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
      <p className="text-xs font-bold text-gray-500">{nom}</p>
      <p className="text-2xl font-black text-gray-800">{nombre(valeur)}</p>
    </div>
  );
}

export default function AdminAudience() {
  const navigate = useNavigate();
  const [jours, setJours] = useState(30);
  const [donnees, setDonnees] = useState<Audience | null>(null);
  const [erreur, setErreur] = useState("");

  const charger = useCallback(async () => {
    setErreur(""); setDonnees(null);
    try {
      const r = await fetch(`${config.API_BASE_URL}/audience/admin?jours=${jours}`, { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
      const d = await r.json();
      if (d.success) setDonnees(d); else setErreur(d.message || "Erreur serveur");
    } catch { setErreur("Impossible de contacter le serveur."); }
  }, [jours]);
  useEffect(() => { void charger(); }, [charger]);

  const max = Math.max(1, ...(donnees?.parJour.map((j) => j.visiteurs) || []));
  const total = (cle: "vues" | "visiteurs") => donnees?.parJour.reduce((s, j) => s + j[cle], 0);

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-gradient-to-r from-emerald-700 to-emerald-900 text-white px-6 py-5 flex items-center gap-4">
        <button onClick={() => navigate("/admin")} className="text-white/80 hover:text-white whitespace-nowrap shrink-0">← Retour Admin</button>
        <div>
          <h1 className="text-2xl font-bold">📈 Audience</h1>
          <p className="text-emerald-200 text-sm mt-0.5">Visites et actions importantes. Totaux anonymes : personne n'est suivi.</p>
        </div>
      </div>
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div className="flex gap-2">
          {[7, 30, 90].map((n) => (
            <button key={n} onClick={() => setJours(n)} aria-pressed={jours === n}
              className={`px-4 py-2 rounded-xl text-sm font-bold border ${jours === n ? "bg-emerald-700 text-white border-emerald-700" : "bg-white text-gray-700 border-gray-200"}`}>{n} jours</button>
          ))}
        </div>
        {erreur && (
          <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 font-semibold">
            {erreur} <button onClick={charger} className="underline">Réessayer</button>
          </div>
        )}
        {!donnees && !erreur && <p className="text-sm text-gray-500">Chargement…</p>}
        {donnees && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Carte nom="Visites (un visiteur par jour)" valeur={total("visiteurs")} />
              <Carte nom="Pages vues" valeur={total("vues")} />
              {EVENEMENTS.map(([cle, nom]) => <Carte key={cle} nom={nom} valeur={donnees.evenements[cle]} />)}
            </div>
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
              <h2 className="text-sm font-bold text-gray-700 mb-3">Visiteurs par jour (maximum : {nombre(max)})</h2>
              <div className="flex items-end gap-px h-32 border-b border-gray-200">
                {donnees.parJour.map((j) => (
                  <div key={j.jour} title={`${jourCourt(j.jour)} : ${j.visiteurs} visiteurs, ${j.vues} pages vues`} className="flex-1 bg-emerald-600 rounded-t" style={{ height: `${(j.visiteurs / max) * 100}%` }} />
                ))}
              </div>
              <div className="flex justify-between text-xs text-gray-500 mt-1">
                <span>{jourCourt(donnees.parJour[0].jour)}</span><span>{jourCourt(donnees.parJour[donnees.parJour.length - 1].jour)}</span>
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
              <h2 className="text-sm font-bold text-gray-700 mb-3">Pages les plus vues</h2>
              {donnees.pages.length === 0 ? <p className="text-sm text-gray-500">Aucune visite comptée pour le moment.</p> : (
                <ul className="divide-y divide-gray-100">
                  {donnees.pages.map((p) => (
                    <li key={p.page} className="py-2 flex justify-between gap-3 text-sm"><span className="text-gray-700 break-all">{p.page === "/" ? "Accueil" : p.page}</span><b>{nombre(p.vues)}</b></li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
