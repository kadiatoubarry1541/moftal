import { useCallback, useEffect, useState } from "react";
import { config } from "../config/api";
import { trHors, useTraduction } from "../i18n/traduction";

// Réseau des imams : chercher une mosquée, rejoindre sa communauté (tout le monde)
// et demander une connexion à un autre imam (imams validés seulement).
interface ImamTrouve {
  numero_h: string;
  nom_mosquee: string;
  quartier?: string | null;
  ville?: string | null;
  pays?: string | null;
  bio?: string | null;
  prenom?: string | null;
  nom_famille?: string | null;
  photo?: string | null;
  nb_fideles?: string | number;
  membre?: boolean;
  demande_envoyee?: string | null;
  demande_recue?: string | null;
}

const BASE = `${(config.API_BASE_URL || "").replace(/\/api\/?$/, "") || "http://localhost:5002"}/api/imam-network`;
const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });
const champ = "w-full min-w-0 border border-indigo-200 rounded-lg px-3 py-2 text-sm bg-white";
const bouton = "min-h-[40px] px-3 py-2 rounded-lg text-sm font-semibold disabled:opacity-60";

export default function TrouverImam({ valide, moi, paysDefaut }: { valide: boolean; moi?: string; paysDefaut: string }) {
  const { tr } = useTraduction();
  const [imams, setImams] = useState<ImamTrouve[]>([]);
  const [recherche, setRecherche] = useState("");
  const [pays, setPays] = useState(paysDefaut);
  const [etat, setEtat] = useState<"charge" | "pret" | "erreur">("charge");
  const [enCours, setEnCours] = useState("");

  const charger = useCallback(async (p: string, mots: string) => {
    try {
      const r = await fetch(`${BASE}/imams/${encodeURIComponent(p.trim() || "Guinée")}?search=${encodeURIComponent(mots.trim())}`, { headers: entetes() });
      if (!r.ok) throw new Error();
      setImams((await r.json()).imams || []);
      setEtat("pret");
    } catch {
      setEtat("erreur");
    }
  }, []);

  useEffect(() => { charger(paysDefaut, ""); }, [charger, paysDefaut]);

  async function agir(imam: ImamTrouve, methode: string, chemin: string) {
    setEnCours(imam.numero_h);
    try {
      const r = await fetch(`${BASE}/${chemin}`, { method: methode, headers: entetes(), ...(methode === "POST" ? { body: "{}" } : {}) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.success === false) alert(trHors(d.message || "L'action n'a pas été enregistrée. Réessayez."));
      await charger(pays, recherche);
    } catch {
      alert(tr("Connexion impossible : l'action n'a pas été enregistrée. Réessayez."));
    } finally {
      setEnCours("");
    }
  }

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); setEtat("charge"); charger(pays, recherche); }} className="grid grid-cols-1 sm:grid-cols-[2fr_1fr_auto] gap-2 mb-4">
        <input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder={tr("Mosquée, quartier ou ville")} aria-label={tr("Mosquée, quartier ou ville")} className={champ} />
        <input value={pays} onChange={(e) => setPays(e.target.value)} placeholder={tr("Pays")} aria-label={tr("Pays")} className={champ} />
        <button type="submit" className={`${bouton} bg-indigo-600 text-white`}>{tr("Rechercher")}</button>
      </form>

      {etat === "charge" && <p className="text-center text-slate-500 py-8">{tr("Chargement...")}</p>}
      {etat === "erreur" && <p role="alert" className="text-center text-red-700 py-8">{tr("La liste n'a pas pu être chargée. Réessayez.")}</p>}
      {etat === "pret" && imams.length === 0 && <p className="text-center text-slate-500 py-8">{tr("Aucune mosquée trouvée.")}</p>}

      {etat === "pret" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {imams.map((i) => {
            const attente = enCours === i.numero_h;
            const connecte = i.demande_envoyee === "accepted" || i.demande_recue === "accepted";
            return (
              <div key={i.numero_h} className="bg-white border border-slate-200 rounded-xl p-4 min-w-0">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 shrink-0 rounded-full bg-indigo-50 overflow-hidden flex items-center justify-center text-xl">
                    {i.photo ? <img src={i.photo} alt="" className="w-full h-full object-cover" /> : "🕌"}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 break-words">{i.nom_mosquee}</div>
                    <div className="text-sm text-indigo-700 break-words">{i.prenom} {i.nom_famille}</div>
                    <div className="text-xs text-slate-500 break-words">{[i.quartier, i.ville, i.pays].filter(Boolean).join(", ")} · {i.nb_fideles || 0} {tr("fidèle(s)")}</div>
                  </div>
                </div>
                {i.bio && <p className="text-sm text-slate-600 mt-2 break-words">{i.bio}</p>}
                {i.numero_h === moi ? (
                  <p className="text-sm font-semibold text-slate-500 mt-3">{tr("C'est votre mosquée")}</p>
                ) : (
                  <div className="flex flex-wrap gap-2 mt-3">
                    {i.membre ? (
                      <button type="button" disabled={attente} className={`${bouton} bg-slate-100 text-slate-700`}
                        onClick={() => { if (confirm(tr("Quitter cette communauté ?"))) agir(i, "DELETE", `community/leave/${encodeURIComponent(i.numero_h)}`); }}>
                        {tr("✓ Membre · Quitter")}
                      </button>
                    ) : (
                      <button type="button" disabled={attente} className={`${bouton} bg-indigo-600 text-white`}
                        onClick={() => agir(i, "POST", `community/join/${encodeURIComponent(i.numero_h)}`)}>
                        {tr("Rejoindre la communauté")}
                      </button>
                    )}
                    {valide && (connecte ? (
                      <span className={`${bouton} bg-green-50 text-green-700`}>{tr("🤝 Connectés")}</span>
                    ) : i.demande_recue === "pending" ? (
                      <button type="button" disabled={attente} className={`${bouton} bg-green-600 text-white`}
                        onClick={() => agir(i, "PUT", `connect/${encodeURIComponent(i.numero_h)}/accept`)}>
                        {tr("Accepter sa demande")}
                      </button>
                    ) : i.demande_envoyee ? (
                      <span className={`${bouton} bg-amber-50 text-amber-800`}>{tr("⏳ Demande envoyée")}</span>
                    ) : (
                      <button type="button" disabled={attente} className={`${bouton} border border-indigo-600 text-indigo-700`}
                        onClick={() => agir(i, "POST", `connect/${encodeURIComponent(i.numero_h)}`)}>
                        {tr("Demander une connexion")}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
