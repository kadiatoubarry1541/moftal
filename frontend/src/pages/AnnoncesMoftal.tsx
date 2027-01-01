import { useCallback, useEffect, useState } from "react";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from "../components/BoutonRetour";

interface Reponse { id: number; pro: string; nom?: string | null; de_moftal: boolean; texte: string; created_at: string }
interface Annonce { id: number; titre: string; message: string; created_at: string; reponses: Reponse[] }

const appeler = (chemin: string, corps?: unknown) => fetch(`${config.API_BASE_URL}/annonces-pro${chemin}`, {
  method: corps ? "POST" : "GET",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}` },
  body: corps ? JSON.stringify(corps) : undefined,
}).then(r => r.json());
const quand = (d: string) => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const champ = "w-full border border-gray-300 rounded-xl px-3 py-3 text-sm bg-white text-gray-900";

// Une discussion privée entre un professionnel et Moftal, sous une annonce
function Discussion({ annonce, pro, nom, reponses, moftal, onEnvoye }: {
  annonce: number; pro?: string; nom?: string; reponses: Reponse[]; moftal: boolean; onEnvoye: () => void;
}) {
  const { tr } = useTraduction();
  const [texte, setTexte] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const envoyer = async () => {
    if (!texte.trim() || envoi) return;
    setEnvoi(true); setErreur("");
    try {
      const d = await appeler(`/${annonce}/reponses`, { texte, pro });
      if (d.success) { setTexte(""); onEnvoye(); } else setErreur(d.message || "Erreur serveur");
    } catch { setErreur("Erreur de connexion. Réessayez."); }
    finally { setEnvoi(false); }
  };
  return (
    <div className="mt-3 border-t border-gray-100 pt-3">
      {nom && <div className="text-sm font-bold text-gray-900 mb-2">{nom}</div>}
      {reponses.map(r => (
        <div key={r.id} className={`rounded-xl px-3 py-2 mb-2 text-sm text-gray-900 ${r.de_moftal ? "bg-green-50" : "bg-gray-100"}`}>
          <div className="text-xs text-gray-600">{r.de_moftal ? "Moftal" : moftal ? tr("Professionnel") : tr("Vous")} · {quand(r.created_at)}</div>
          <div className="whitespace-pre-wrap break-words">{r.texte}</div>
        </div>
      ))}
      <div className="flex gap-2">
        <input value={texte} onChange={e => setTexte(e.target.value)} maxLength={2000} aria-label={tr("Votre réponse")} placeholder={moftal ? tr("Répondre à ce professionnel") : tr("Répondre à Moftal (privé)")} className={champ} />
        <button onClick={envoyer} disabled={envoi || !texte.trim()} className="px-4 rounded-xl bg-green-700 text-white text-sm font-bold disabled:opacity-50">{tr("Envoyer")}</button>
      </div>
      {erreur && <p role="alert" className="text-sm text-red-600 mt-2">{tr(erreur)}</p>}
    </div>
  );
}

/** Annonces officielles de Moftal aux professionnels (/annonces-moftal). L'admin écrit ici ; chaque pro répond en privé. */
export default function AnnoncesMoftal() {
  const { tr } = useTraduction();
  const [annonces, setAnnonces] = useState<Annonce[] | null>(null);
  const [moftal, setMoftal] = useState(false);
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ titre: "", message: "" });
  const [envoi, setEnvoi] = useState(false);
  const charger = useCallback(() => {
    appeler("").then(d => { if (d.success) { setAnnonces(d.annonces); setMoftal(d.moftal); } else setMessage(d.message || "Erreur serveur"); })
      .catch(() => setMessage("Erreur de connexion. Réessayez."));
  }, []);
  useEffect(charger, [charger]);

  const publier = async () => {
    if (envoi || !window.confirm(tr("Envoyer cette annonce à tous les professionnels ?"))) return;
    setEnvoi(true); setMessage("");
    try {
      const d = await appeler("", form);
      if (d.success) { setForm({ titre: "", message: "" }); setMessage(tr("✅ Annonce envoyée à {n} professionnel(s).", { n: d.destinataires })); charger(); }
      else setMessage(d.message || "Erreur serveur");
    } catch { setMessage("Erreur de connexion. Réessayez."); }
    finally { setEnvoi(false); }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-5 text-gray-900">
      <BoutonRetour />
      <h1 className="text-2xl font-extrabold mt-4 mb-1 text-gray-900 dark:text-white">📢 {tr("Annonces de Moftal")}</h1>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">{moftal ? tr("Votre annonce est envoyée à tous les professionnels. Leurs réponses ne sont visibles que par vous.") : tr("Votre réponse est privée : seul Moftal la voit.")}</p>
      {message && <p role="status" className="text-sm font-semibold bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4">{tr(message)}</p>}
      {moftal && (
        <div className="bg-white border border-gray-200 rounded-2xl p-4 mb-5 space-y-3">
          <input value={form.titre} onChange={e => setForm(f => ({ ...f, titre: e.target.value }))} maxLength={150} placeholder={tr("Titre de l'annonce")} className={champ} />
          <textarea value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))} rows={4} maxLength={5000} placeholder={tr("Votre message à tous les professionnels")} className={champ} />
          <button onClick={publier} disabled={envoi || !form.titre.trim() || !form.message.trim()} className="w-full py-3 rounded-xl bg-green-700 text-white font-bold disabled:opacity-50">{envoi ? tr("Envoi…") : tr("Envoyer à tous les professionnels")}</button>
        </div>
      )}
      {!annonces && !message && <p className="text-sm text-gray-500">{tr("Chargement…")}</p>}
      {annonces?.length === 0 && <p className="text-sm text-gray-500">{tr("Aucune annonce pour le moment.")}</p>}
      <div className="space-y-4">
        {(annonces || []).map(a => (
          <div key={a.id} className="bg-white border border-gray-200 rounded-2xl p-4">
            <div className="text-xs text-gray-500">{quand(a.created_at)}</div>
            <h2 className="text-lg font-bold">{a.titre}</h2>
            <p className="text-sm whitespace-pre-wrap break-words mt-1">{a.message}</p>
            {moftal
              ? [...new Set(a.reponses.map(r => r.pro))].map(pro => {
                  const l = a.reponses.filter(r => r.pro === pro);
                  return <Discussion key={pro} annonce={a.id} pro={pro} nom={l[0].nom || pro} reponses={l} moftal onEnvoye={charger} />;
                })
              : <Discussion annonce={a.id} reponses={a.reponses} moftal={false} onEnvoye={charger} />}
          </div>
        ))}
      </div>
    </div>
  );
}
