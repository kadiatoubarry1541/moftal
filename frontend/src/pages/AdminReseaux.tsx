import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { config } from "../config/api";
import { getPhotoUrl } from "../utils/auth";

interface Inscription {
  id: number; source: "imam" | "pro"; type: string; numero_h: string; nom: string; adresse?: string | null; quartier?: string | null; ville: string;
  pays?: string | null; bio?: string | null; statut: "pending" | "approved" | "rejected"; motif?: string | null; personne?: string | null;
  photo?: string | null; telephone?: string | null; dejaImams?: string[];
}
const ONGLETS = [["pending", "À valider"], ["approved", "Validés"], ["rejected", "Refusés ou retirés"]] as const;
const METIERS: Record<string, string> = {
  imam: "🕌 Imam", mosque: "🕌 Mosquée", clinic: "🏥 Clinique", school: "🏫 École", madrasa: "📖 Madrasa", enterprise: "🏢 Entreprise",
  commerce: "🛍️ Commerce", ngo: "🤝 ONG", security_agency: "🛡️ Sécurité", supplier: "📦 Fournisseur", journalist: "📰 Journaliste", scientist: "🔬 Scientifique",
};

export default function AdminReseaux() {
  const { tr } = useTraduction()
  const navigate = useNavigate();
  const [liste, setListe] = useState<Inscription[] | null>(null);
  const [maximum, setMaximum] = useState(3);
  const [onglet, setOnglet] = useState<Inscription["statut"]>("pending");
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [enCours, setEnCours] = useState("");

  const appeler = useCallback(async (chemin: string, method = "GET", corps?: unknown) => {
    const r = await fetch(`${config.API_BASE_URL}/reseaux-admin${chemin}`, {
      method, headers: { Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" }, body: corps ? JSON.stringify(corps) : undefined,
    });
    const d = await r.json().catch(() => ({}));
    if (!d.limite && (!r.ok || !d.success)) throw new Error(trHors(d.message || "Erreur de connexion. Réessayez."));
    return d;
  }, []);
  const charger = useCallback(() => appeler("").then((d) => { setListe(d.inscriptions); setMaximum(d.maximum); })
    .catch((e) => setMessage({ ok: false, texte: e.message })), [appeler]);
  useEffect(() => { void charger(); }, [charger]);

  const decider = async (i: Inscription, decision: "approved" | "rejected") => {
    let reason: string | null = "";
    if (decision === "rejected") {
      reason = prompt(i.statut === "approved"
        ? tr("Pourquoi retirer {nom} ? (décès, départ…)", { nom: i.personne || i.nom })
        : tr("Pourquoi refuser {nom} ? (la personne verra ce motif)", { nom: i.personne || i.nom }));
      if (reason === null) return;
    }
    setEnCours(`${i.source}${i.id}`);
    try {
      const chemin = `/${i.source}/${i.id}`;
      let d = await appeler(chemin, "PUT", { decision, reason });
      if (d.limite) {
        if (!confirm(`${d.message}\n\n${tr("La limite normale est de {n}. Accepter quand même cette personne (très grande mosquée) ?", { n: maximum })}`)) { setEnCours(""); return; }
        d = await appeler(chemin, "PUT", { decision, exception: true });
      }
      setMessage({ ok: true, texte: trHors(d.message) });
      await charger();
    } catch (e) { setMessage({ ok: false, texte: (e as Error).message }); }
    setEnCours("");
  };
  const visibles = (liste || []).filter((i) => i.statut === onglet);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b shadow-sm sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 min-h-14 py-1.5 flex items-center gap-3">
          <button onClick={() => navigate(-1)} aria-label={tr("Retour")} className="w-10 h-10 rounded-lg text-gray-600 hover:bg-gray-100">←</button>
          <h1 className="font-bold text-gray-800">{tr("🕌 Réseaux : imams et professionnels")}</h1>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-6 space-y-4">
        <div className="flex flex-wrap gap-2">
          {ONGLETS.map(([id, nom]) => (
            <button key={id} onClick={() => setOnglet(id)} className={`px-4 py-2 rounded-lg text-sm font-semibold ${onglet === id ? "bg-indigo-600 text-white" : "bg-white border border-gray-200 text-gray-700"}`}>
              {tr(nom)} ({(liste || []).filter((i) => i.statut === id).length})
            </button>
          ))}
        </div>
        {message && <p role="status" className={`rounded-lg p-3 text-sm font-medium ${message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{message.texte}</p>}
        {!liste ? !message && <p className="text-center text-gray-500 py-10">{tr("Chargement…")}</p>
          : visibles.length === 0 ? <p className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">{tr("Personne ici pour le moment.")}</p>
          : visibles.map((i) => (
            <article key={`${i.source}${i.id}`} className="bg-white rounded-xl border border-gray-200 p-4 space-y-2">
              <div className="flex items-center gap-3">
                {i.photo && <img src={getPhotoUrl(i.photo) || undefined} alt="" className="w-14 h-14 rounded-full object-cover border" />}
                <div className="min-w-0">
                  <h2 className="font-bold text-gray-900 break-words">{i.personne || i.numero_h}</h2>
                  <p className="text-sm text-indigo-700 break-words">{METIERS[i.type] || i.type} · {i.nom}</p>
                </div>
              </div>
              <p className="text-sm text-gray-600 break-words">{[i.adresse, i.quartier, i.ville, i.pays].filter(Boolean).join(", ")}</p>
              {i.bio && <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{i.bio}</p>}
              <p className="text-xs text-gray-500 break-words">{[i.telephone, i.numero_h].filter(Boolean).join(" · ")}</p>
              {!!i.dejaImams?.length && (
                <p className={`rounded-lg p-2 text-sm ${i.dejaImams.length >= maximum ? "bg-red-50 text-red-700 font-semibold" : "bg-gray-50 text-gray-700"}`}>
                  {i.dejaImams.length >= maximum ? "⚠️ " : ""}{tr("Imams déjà validés dans cette mosquée (")}{i.dejaImams.length}{" "}{tr("sur")}{" "}{maximum}) : {i.dejaImams.join(", ")}
                </p>
              )}
              {i.statut === "rejected" && i.motif && <p className="text-sm text-red-700">{tr("Motif :")}{" "}{i.motif}</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                {i.statut !== "approved" && <button disabled={enCours === `${i.source}${i.id}`} onClick={() => decider(i, "approved")} className="bg-green-600 hover:bg-green-700 text-white font-semibold px-4 py-2 rounded-lg disabled:opacity-50">{tr("✅ Valider")}</button>}
                {i.statut !== "rejected" && <button disabled={enCours === `${i.source}${i.id}`} onClick={() => decider(i, "rejected")} className="bg-red-50 hover:bg-red-100 text-red-700 font-semibold px-4 py-2 rounded-lg disabled:opacity-50">{i.statut === "approved" ? tr("Retirer") : tr("Refuser")}</button>}
              </div>
            </article>
          ))}
      </main>
    </div>
  );
}
