import { useCallback, useEffect, useState } from "react";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from "../components/BoutonRetour";
import CarteCommande from "../components/CarteCommande";
import { appelCommandes, type CommandePayee } from "../utils/commandesMoftal";

/** Ce que la personne a payé à des établissements : suivi de la commande et code de remise. */
export default function MesAchats() {
  const { tr } = useTraduction();
  const [achats, setAchats] = useState<CommandePayee[] | null>(null);
  const [erreur, setErreur] = useState("");
  const charger = useCallback(() => appelCommandes("moi/achats").then(d => setAchats(d.achats)).catch((e: Error) => setErreur(e.message)), []);
  useEffect(() => { charger(); }, [charger]);
  const confirmer = async (id: string) => {
    if (!window.confirm(tr("Avez-vous bien reçu toute la commande ? L'établissement sera payé."))) return;
    setErreur("");
    try { await appelCommandes(`moi/achats/${id}/recu`, {}); await charger(); } catch (e) { setErreur((e as Error).message); }
  };
  return (
    <div className="max-w-2xl mx-auto px-4 py-5">
      <BoutonRetour />
      <h1 className="text-2xl font-extrabold mt-4 mb-4 text-gray-900 dark:text-white">🛍️ {tr("Mes achats")}</h1>
      {erreur && <p role="alert" className="text-sm font-semibold text-red-600 mb-3">{tr(erreur)}</p>}
      {!achats && !erreur && <p className="text-sm text-gray-500">{tr("Chargement…")}</p>}
      {achats?.length === 0 && <p className="text-sm text-gray-500">{tr("Vous n'avez encore rien acheté sur Moftal.")}</p>}
      <div className="grid gap-3">
        {(achats || []).map(a => (
          <CarteCommande key={a.id} c={a} titre={a.etablissement}>
            {a.genre === "commande" && a.code && (<>
              <div style={{ background: "#f0fdf4", border: "1px solid #86efac", borderRadius: 12, padding: 12, marginTop: 6, textAlign: "center" }}>
                <div style={{ fontSize: 12, color: "#166534" }}>{tr("Votre code — donnez-le seulement quand vous avez la commande en main")}</div>
                <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: 6, color: "#14532d" }}>{a.code}</div>
              </div>
              <button onClick={() => confirmer(a.id)} style={{ marginTop: 6, padding: 12, borderRadius: 10, border: "1.5px solid #166534", background: "white", color: "#166534", fontWeight: 700, cursor: "pointer" }}>{tr("J'ai bien reçu ma commande")}</button>
            </>)}
          </CarteCommande>
        ))}
      </div>
    </div>
  );
}
