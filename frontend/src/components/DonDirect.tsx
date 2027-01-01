import { trHors } from "../i18n/traduction";
import { useEffect, useState } from "react";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";

interface Props {
  personne: { id: string; prenom: string; nomFamille: string };
  onClose: () => void;
  /** Appelé quand le don est noté dans l'historique */
  onFait: () => void;
}
interface Contact { phone: string; address: string; location: string }

const appeler = (chemin: string, init: RequestInit = {}) => fetch(`${config.API_BASE_URL}/zakat/${chemin}`, {
  ...init, headers: { Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" },
}).then((r) => r.json());

/** Le donateur joint lui-même la personne choisie et lui donne directement :
 *  l'argent ne passe pas par Moftal, le montant est seulement noté. */
export default function DonDirect({ personne, onClose, onFait }: Props) {
  const { tr } = useTraduction();
  const nom = `${personne.prenom} ${personne.nomFamille}`;
  const [contact, setContact] = useState<Contact | null | undefined>(undefined);
  const [montant, setMontant] = useState("");
  const [solde, setSolde] = useState(0);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const m = Math.trunc(Number(montant)) || 0;

  useEffect(() => {
    appeler(`pauvre/${personne.id}/contact`)
      .then((d) => { if (d.success) setContact(d.contact); else setErreur(trHors(d.message || "Erreur de connexion.")); })
      .catch(() => setErreur(trHors("Erreur de connexion.")));
    // Argent déposé avant sur Moftal : il reste utilisable
    appeler("mon-compte").then((d) => { if (d.success) setSolde(Number(d.compte?.solde) || 0); }).catch(() => {});
  }, [personne.id]);

  const envoyer = async (chemin: string) => {
    if (m <= 0 || envoi) return;
    setErreur(""); setEnvoi(true);
    try {
      const d = await appeler(`${chemin}/${personne.id}`, { method: "POST", body: JSON.stringify({ montant: m }) });
      if (d.success) { alert(tr(d.message)); onFait(); } else setErreur(trHors(d.message || "Erreur de connexion."));
    } catch { setErreur(trHors("Erreur de connexion.")); }
    setEnvoi(false);
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
      <form onSubmit={(e) => { e.preventDefault(); void envoyer("don-direct"); }} className="bg-white rounded-lg p-6 w-full max-w-md max-h-full overflow-y-auto space-y-4">
        <h3 className="text-xl font-bold text-gray-900 break-words">🤲 {tr("Donner directement à {nom}", { nom })}</h3>
        {contact === undefined && !erreur && <p className="text-gray-500">…</p>}
        {contact === null && <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">{tr("Le contact de cette personne n'est pas encore disponible. Choisissez une autre personne dans la liste.")}</p>}
        {contact && (
          <>
            <p className="text-sm text-gray-700">{tr("Appelez cette personne et donnez-lui vous-même, en main propre ou par Orange Money / MTN MoMo. Moftal ne reçoit pas l'argent.")}</p>
            <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="block text-center bg-green-50 border border-green-300 text-green-800 text-xl font-bold py-3 rounded-lg">📞 {contact.phone}</a>
            <p className="text-sm text-gray-700 break-words">📍 {[contact.address, contact.location].filter(Boolean).join(", ")}</p>
          </>
        )}
        {(contact || solde > 0) && (
          <label className="block text-sm font-medium text-gray-700">{tr("Après le don, écrivez le montant pour le garder dans votre historique :")}
            <input type="number" inputMode="numeric" min={1} step={1} aria-label={tr("Montant (GNF)")} placeholder={tr("Montant (GNF)")} value={montant} onChange={(e) => setMontant(e.target.value)}
              className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-3 text-lg focus:outline-none focus:ring-2 focus:ring-green-500" />
          </label>
        )}
        {solde > 0 && (
          <div className="text-sm text-green-700">{tr("Déjà sur votre compte Zakat : {n} GNF", { n: solde.toLocaleString("fr-FR") })}
            <button type="button" disabled={envoi || !m || m > solde} onClick={() => void envoyer("donner-au-pauvre")} className="ml-2 underline font-semibold disabled:opacity-50">{tr("Utiliser mon ancien solde")}</button>
          </div>
        )}
        {erreur && <p role="alert" className="text-sm text-red-700">{tr(erreur)}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 bg-gray-200 hover:bg-gray-300 text-gray-800 py-3 rounded-lg">{tr("Fermer")}</button>
          {contact && <button disabled={envoi || !m} className="flex-1 bg-green-600 hover:bg-green-700 text-white font-semibold py-3 rounded-lg disabled:opacity-50">{envoi ? "…" : tr("J'ai donné")}</button>}
        </div>
      </form>
    </div>
  );
}
