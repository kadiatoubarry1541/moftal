import { trHors, localeDate } from "../i18n/traduction";
import { useCallback, useEffect, useState } from "react";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";

interface Paiement {
  id: string;
  tx_ref: string;
  payer_numero_h: string;
  amount: string;
  purpose: string;
  created_at: string;
  deblocage_erreur: string;
}

/** Argent reçu mais achat non débloqué : l'admin relance, ou note comment il l'a réglé. */
export default function PaiementsATraiter() {
  const { tr } = useTraduction();
  const [paiements, setPaiements] = useState<Paiement[] | null>(null);
  const [message, setMessage] = useState("");
  const [enCours, setEnCours] = useState("");

  const appeler = useCallback(async (chemin: string, corps?: object) => {
    const r = await fetch(`${config.API_BASE_URL}/payment/admin/${chemin}`, {
      method: corps ? "POST" : "GET",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
      body: corps && JSON.stringify(corps),
    });
    return r.json();
  }, []);

  const charger = useCallback(async () => {
    try {
      const d = await appeler("a-traiter");
      if (d.success) setPaiements(d.paiements);
      else setMessage(trHors(d.message || "Erreur"));
    } catch {
      setMessage(trHors("Impossible de contacter le serveur."));
    }
  }, [appeler]);
  useEffect(() => { void charger(); }, [charger]);

  const agir = async (id: string, chemin: string, corps: object) => {
    setEnCours(id);
    setMessage("");
    try {
      const d = await appeler(chemin, corps);
      setMessage(trHors(d.message || (d.success ? "" : "Erreur")));
      await charger();
    } catch {
      setMessage(trHors("Impossible de contacter le serveur."));
    } finally {
      setEnCours("");
    }
  };

  const regler = (id: string) => {
    const note = window.prompt(tr("Comment ce paiement a-t-il été réglé ? (remboursé, activé à la main…)"))?.trim();
    if (note) void agir(id, `regle/${id}`, { note });
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-bold text-gray-700">{tr("💳 Paiements à traiter")}</p>
        <button onClick={charger} className="text-xs font-semibold text-emerald-700 hover:underline">{tr("🔄 Actualiser")}</button>
      </div>
      {message && <p className="text-sm text-amber-700 font-semibold mb-2">{tr(message)}</p>}
      {paiements === null ? (
        !message && <p className="text-sm text-gray-400">{tr("Chargement…")}</p>
      ) : paiements.length === 0 ? (
        <p className="text-sm text-emerald-700 font-semibold">{tr("✅ Aucun paiement à traiter.")}</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {paiements.map((p) => (
            <li key={p.id} className="py-3">
              <p className="text-sm font-semibold text-gray-800">
                {Number(p.amount).toLocaleString("fr-GN")} GNF · {p.payer_numero_h}
              </p>
              <p className="text-xs text-gray-500 mt-0.5 break-words">
                {p.purpose} · {new Date(p.created_at).toLocaleString(localeDate())} · {p.tx_ref}
              </p>
              <p className="text-xs text-red-700 mt-1 break-words">{p.deblocage_erreur}</p>
              <div className="flex flex-wrap gap-2 mt-2">
                <button disabled={enCours === p.id} onClick={() => agir(p.id, `relancer/${p.id}`, {})}
                  className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50">
                  {tr("🔁 Relancer")}
                </button>
                <button disabled={enCours === p.id} onClick={() => regler(p.id)}
                  className="px-3 py-2 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold disabled:opacity-50">
                  {tr("✓ Réglé autrement")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
