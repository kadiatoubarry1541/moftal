import { useEffect, useState } from "react";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";

interface Regles { min: number; max: number; mois: number; jours: number; commissionPct: number; fraisPct: number | null }
const url = `${config.API_BASE_URL}/withdrawal-requests`;
const entetes = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}` });
const n = (x: number) => x.toLocaleString("fr-FR");

/** Règles d'un retrait et ce qui sera retiré. `admin` : l'administration écrit ici les frais de son service de paiement. */
export default function ReglesRetrait({ montant = 0, admin = false, onChange }: { montant?: number; admin?: boolean; onChange?: () => void }) {
  const { tr } = useTraduction();
  const [r, setR] = useState<Regles | null>(null);
  const [frais, setFrais] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    fetch(`${url}/regles`, { headers: entetes() }).then(x => x.json())
      .then(d => { if (d.success) { setR(d); setFrais(d.fraisPct == null ? "" : String(d.fraisPct).replace(".", ",")); } }).catch(() => { /* règles non affichées : le serveur les vérifie */ });
  }, []);
  if (!r) return null;
  const enregistrer = async () => {
    try {
      const d = await fetch(`${url}/admin/frais`, { method: "PUT", headers: entetes(), body: JSON.stringify({ fraisPct: frais }) }).then(x => x.json());
      if (d.success) { setR({ ...r, fraisPct: d.fraisPct }); setMessage("✅ Enregistré"); onChange?.(); } else setMessage(d.message || "Erreur serveur");
    } catch { setMessage("Erreur de connexion. Réessayez."); }
  };
  // Même calcul que le serveur (reglesMoftalPay.js)
  const f = Math.ceil((montant * Math.round((r.fraisPct ?? 0) * 100)) / 10000), c = Math.ceil((montant * r.commissionPct) / 100);
  return (
    <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-900 mb-4">
      <div>{tr("Retrait : après {mois} mois sur Moftal, minimum {min} GNF, maximum {max} GNF, un par semaine.", { mois: r.mois, min: n(r.min), max: n(r.max) })}</div>
      {admin ? (
        <div className="mt-3">
          <label className="font-bold block mb-1" htmlFor="frais-paiement">{tr("Frais de votre service de paiement (%)")}</label>
          <div className="flex gap-2">
            <input id="frais-paiement" value={frais} onChange={e => setFrais(e.target.value)} inputMode="decimal" placeholder="—" className="w-24 border border-blue-300 rounded-lg px-3 py-2 bg-white text-gray-900" />
            <button onClick={enregistrer} className="px-4 py-2 bg-blue-700 text-white rounded-lg font-bold">{tr("Enregistrer")}</button>
          </div>
          <p className="mt-1 text-xs">{r.fraisPct == null ? tr("⚠️ Regardez votre contrat et écrivez le pourcentage : sans lui, aucun retrait ne peut être payé.") : tr("Le professionnel reçoit : montant − ces frais − 1 %.")}</p>
          {message && <p role="status" className="mt-1 font-semibold">{tr(message)}</p>}
        </div>
      ) : r.fraisPct == null
        ? <div className="mt-1">{tr("Les frais de paiement et 1 % de commission seront retirés du montant.")}</div>
        : montant >= r.min && <div className="mt-1 font-bold">{tr("Vous recevrez {net} GNF (frais de paiement {frais} GNF, commission {com} GNF).", { net: n(montant - f - c), frais: n(f), com: n(c) })}</div>}
    </div>
  );
}
