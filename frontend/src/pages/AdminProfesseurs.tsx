import { trHors, localeDate } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { config } from "../config/api";
import { getPhotoUrl } from "../utils/auth";

interface Prof {
  id: string; name: string; specialty: string; city?: string | null; bio?: string | null; experience?: number | null;
  hourlyRate?: string | number | null; qualifications?: string[] | null; finLe?: string; aJour?: boolean; statut: "pending" | "approved" | "rejected";
  decisionReason?: string | null; photo?: string | null; phone?: string | null; email?: string | null; numeroH?: string | null;
}
const ONGLETS = [["pending", "À valider"], ["approved", "Approuvés"], ["rejected", "Refusés"]] as const;

export default function AdminProfesseurs() {
  const { tr } = useTraduction()
  const navigate = useNavigate();
  const [liste, setListe] = useState<Prof[] | null>(null);
  const [onglet, setOnglet] = useState<Prof["statut"]>("pending");
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [enCours, setEnCours] = useState("");

  const appeler = useCallback(async (chemin: string, method = "GET", corps?: unknown) => {
    const r = await fetch(`${config.API_BASE_URL}/education/admin/professors${chemin}`, {
      method, headers: { Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" }, body: corps ? JSON.stringify(corps) : undefined,
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) throw new Error(trHors(d.message || "Erreur de connexion. Réessayez."));
    return d;
  }, []);
  const charger = useCallback(() => appeler("").then((d) => setListe(d.professors)).catch((e) => setMessage({ ok: false, texte: e.message })), [appeler]);
  useEffect(() => { void charger(); }, [charger]);

  const decider = async (p: Prof, decision: "approved" | "rejected") => {
    let reason: string | null = "";
    if (decision === "rejected") {
      reason = prompt(tr("Pourquoi refuser {nom} ? (la personne verra ce motif)", { nom: p.name }));
      if (reason === null) return;
    }
    setEnCours(p.id);
    try {
      const d = await appeler(`/${p.id}`, "PUT", { decision, reason });
      setMessage({ ok: true, texte: trHors(d.message) });
      await charger();
    } catch (e) { setMessage({ ok: false, texte: (e as Error).message }); }
    setEnCours("");
  };
  const visibles = (liste || []).filter((p) => p.statut === onglet);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b shadow-sm sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 min-h-14 py-1.5 flex items-center gap-3">
          <button onClick={() => navigate(-1)} aria-label={tr("Retour")} className="w-10 h-10 rounded-lg text-gray-600 hover:bg-gray-100">←</button>
          <h1 className="font-bold text-gray-800">{tr("🎓 Professeurs")}</h1>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-6 space-y-4">
        <div className="flex flex-wrap gap-2">
          {ONGLETS.map(([id, nom]) => (
            <button key={id} onClick={() => setOnglet(id)} className={`px-4 py-2 rounded-lg text-sm font-semibold ${onglet === id ? "bg-purple-600 text-white" : "bg-white border border-gray-200 text-gray-700"}`}>
              {tr(nom)} ({(liste || []).filter((p) => p.statut === id).length})
            </button>
          ))}
        </div>
        {message && <p role="status" className={`rounded-lg p-3 text-sm font-medium ${message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{message.texte}</p>}
        {!liste ? !message && <p className="text-center text-gray-500 py-10">{tr("Chargement…")}</p>
          : visibles.length === 0 ? <p className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">{tr("Aucun professeur ici pour le moment.")}</p>
          : visibles.map((p) => (
            <article key={p.id} className="bg-white rounded-xl border border-gray-200 p-4 space-y-2">
              <div className="flex items-center gap-3">
                {p.photo && <img src={getPhotoUrl(p.photo) || undefined} alt="" className="w-14 h-14 rounded-full object-cover border" />}
                <div className="min-w-0">
                  <h2 className="font-bold text-gray-900 break-words">{p.name}</h2>
                  <p className="text-sm text-purple-700 break-words">{p.specialty}</p>
                </div>
              </div>
              <p className="text-sm text-gray-600">{[p.city, p.experience ? trHors("{a} ans d'expérience", { a: p.experience }) : "", Number(p.hourlyRate) > 0 ? `${Number(p.hourlyRate).toLocaleString("fr-FR")} GNF / h` : ""].filter(Boolean).join(" · ")}</p>
              {!!p.qualifications?.length && <p className="text-sm text-gray-700">{tr("Diplômes :")}{" "}{p.qualifications.join(", ")}</p>}
              {p.bio && <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{p.bio}</p>}
              <p className="text-xs text-gray-500 break-words">{[p.phone, p.email, p.numeroH].filter(Boolean).join(" · ")}</p>
              {p.statut === "approved" && p.finLe && <p className={`text-xs font-medium ${p.aJour ? "text-green-700" : "text-amber-700"}`}>{p.aJour ? tr("Gratuit ou payé jusqu'au") : tr("Abonnement terminé le")} {new Date(p.finLe).toLocaleDateString(localeDate())}</p>}
              {p.statut === "rejected" && p.decisionReason && <p className="text-sm text-red-700">{tr("Motif :")}{" "}{p.decisionReason}</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                {p.statut !== "approved" && <button disabled={enCours === p.id} onClick={() => decider(p, "approved")} className="bg-green-600 hover:bg-green-700 text-white font-semibold px-4 py-2 rounded-lg disabled:opacity-50">{tr("Approuver")}</button>}
                {p.statut !== "rejected" && <button disabled={enCours === p.id} onClick={() => decider(p, "rejected")} className="bg-red-50 hover:bg-red-100 text-red-700 font-semibold px-4 py-2 rounded-lg disabled:opacity-50">{p.statut === "approved" ? tr("Retirer") : tr("Refuser")}</button>}
              </div>
            </article>
          ))}
      </main>
    </div>
  );
}
