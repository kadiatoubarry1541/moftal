import { useEffect, useState } from "react";
import { useTraduction } from "../i18n/traduction";
import { appelCommandes, gnf } from "../utils/commandesMoftal";
import type { RegleLivraison } from "../utils/optionsPaiement";

/** L'administration écrit le montant minimum des produits pour la livraison gratuite. */
export default function ReglageLivraison() {
  const { tr } = useTraduction();
  const [regle, setRegle] = useState<RegleLivraison | null>(null);
  const [minimum, setMinimum] = useState("");
  const [message, setMessage] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const recevoir = (r: RegleLivraison) => { setRegle(r); setMinimum(r.minimum ? String(r.minimum) : ""); };
  useEffect(() => { appelCommandes("regles/livraison").then(d => recevoir(d.livraison)).catch((e: Error) => setMessage(e.message)); }, []);
  const enregistrer = async () => {
    setEnvoi(true); setMessage("");
    try { recevoir((await appelCommandes("admin/livraison", { minimum: minimum || "0" })).livraison); setMessage(tr("✅ Enregistré")); }
    catch (e) { setMessage((e as Error).message); }
    finally { setEnvoi(false); }
  };
  return (
    <details className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-900 mb-4">
      <summary className="font-bold cursor-pointer">🚚 {tr("Livraison gratuite")}{regle && ` : ${regle.minimum > 0
        ? tr("dès {n} produits et {montant} d'achats", { n: regle.offerteDes, montant: gnf(regle.minimum) })
        : tr("dès {n} produits", { n: regle.offerteDes })}`}</summary>
      {regle && (<>
        <label className="font-bold block mt-3 mb-1" htmlFor="minimum-livraison">{tr("Montant minimum des produits (GNF)")}</label>
        <div className="flex gap-2">
          <input id="minimum-livraison" value={minimum} onChange={e => setMinimum(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="0" className="w-40 border border-blue-300 rounded-lg px-3 py-2 bg-white text-gray-900" />
          <button onClick={enregistrer} disabled={envoi} className="px-4 py-2 bg-blue-700 text-white rounded-lg font-bold disabled:opacity-50">{tr("Enregistrer")}</button>
        </div>
        <p className="mt-1 text-xs">{tr("Laissez vide pour ne pas mettre de minimum.")}</p>
      </>)}
      {message && <p role="status" className="mt-2 font-semibold">{message}</p>}
    </details>
  );
}
