import { useEffect, useState } from "react";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";
import PaymentModal from "./PaymentModal";

interface Props {
  personne: { id: string; prenom: string; nomFamille: string };
  onClose: () => void;
  /** Appelé quand l'argent est bien arrivé à la personne */
  onFait: () => void;
}
const MINIMUM = 1000;

/** Dépôt direct à la personne choisie dans la liste : un montant en GNF, puis le paiement. */
export default function DonDirect({ personne, onClose, onFait }: Props) {
  const { tr } = useTraduction();
  const nom = `${personne.prenom} ${personne.nomFamille}`;
  const [montant, setMontant] = useState("");
  const [solde, setSolde] = useState(0);
  const [payer, setPayer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const m = Math.trunc(Number(montant)) || 0;

  const appeler = (chemin: string, init: RequestInit = {}) => fetch(`${config.API_BASE_URL}/zakat/${chemin}`, {
    ...init, headers: { Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" },
  }).then((r) => r.json());

  // Argent déjà déposé avant : il sert d'abord
  useEffect(() => {
    appeler("mon-compte").then((d) => { if (d.success) setSolde(Number(d.compte?.solde) || 0); }).catch(() => {});
  }, []);

  const valider = async () => {
    if (m < MINIMUM) return setErreur(tr("Montant minimum : 1 000 GNF."));
    setErreur("");
    if (m > solde) return setPayer(true);
    setEnvoi(true);
    try {
      const d = await appeler(`donner-au-pauvre/${personne.id}`, { method: "POST", body: JSON.stringify({ montant: m }) });
      if (d.success) { alert(d.message); onFait(); } else setErreur(tr(d.message || "Erreur lors du don"));
    } catch { setErreur(tr("Erreur de connexion.")); }
    setEnvoi(false);
  };

  if (payer) return (
    <PaymentModal isOpen onClose={() => setPayer(false)} onSuccess={onFait} amount={m}
      purpose="zakat_don_pauvre" relatedId={`${personne.id}:${m}`} description={`Don pour ${nom}`} />
  );
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
      <form onSubmit={(e) => { e.preventDefault(); void valider(); }} className="bg-white rounded-lg p-6 w-full max-w-md space-y-4">
        <h3 className="text-xl font-bold text-gray-900 break-words">🤲 {tr("Faire un dépôt à {nom}", { nom })}</h3>
        <label className="block text-sm font-medium text-gray-700">{tr("Montant (GNF)")}
          <input type="number" inputMode="numeric" min={MINIMUM} step={1} autoFocus value={montant} onChange={(e) => setMontant(e.target.value)}
            className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-3 text-lg focus:outline-none focus:ring-2 focus:ring-green-500" />
        </label>
        {solde > 0 && <p className="text-sm text-green-700">{tr("Déjà sur votre compte Zakat : {n} GNF", { n: solde.toLocaleString("fr-FR") })}</p>}
        {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 bg-gray-200 hover:bg-gray-300 text-gray-800 py-3 rounded-lg">{tr("Annuler")}</button>
          <button disabled={envoi || !m} className="flex-1 bg-green-600 hover:bg-green-700 text-white font-semibold py-3 rounded-lg disabled:opacity-50">{envoi ? "…" : tr("Continuer")}</button>
        </div>
      </form>
    </div>
  );
}
