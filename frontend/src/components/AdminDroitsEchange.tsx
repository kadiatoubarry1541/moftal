import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState } from "react";
import { SECTEURS_ECHANGE, PRIX_SECTEUR_ECHANGE, type DroitEchange } from "../utils/secteursEchange";
import { config } from "../config/api";

// Admin : donner à la personne de son choix le droit de publier dans la page
// Échange, secteur par secteur (voir backend/src/utils/droitsEchange.js).
// Chaque secteur ouvert est un compte vendeur Échange que la personne paie à
// son prix, en plus de ses autres comptes. Aucune case cochée = droit retiré.

const API_BASE = (config.API_BASE_URL || "").replace(/\/api\/?$/, "") || "http://localhost:5002";

const gnf = (n?: number | null) => `${(n || 0).toLocaleString("fr-FR")} GNF`;

export default function AdminDroitsEchange({ pro, droits, onClose, onSaved }: {
  pro: { id: string; name: string; ownerNumeroH: string };
  droits: DroitEchange[];
  onClose: () => void;
  onSaved: (droits: DroitEchange[]) => void;
}) {
  const { tr } = useTraduction()
  const [choix, setChoix] = useState<string[]>(droits.map((d) => d.secteur));
  const total = choix.reduce((t, s) => t + (PRIX_SECTEUR_ECHANGE[s] || 0), 0);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");

  const basculer = (id: string) => setChoix((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const enregistrer = async () => {
    setEnvoi(true); setErreur("");
    try {
      const res = await fetch(`${API_BASE}/api/professionals/admin/${pro.id}/droits-echange`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" },
        body: JSON.stringify({ secteurs: choix }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) { setErreur(trHors(data.message || "Le droit n'a pas pu être enregistré.")); return; }
      onSaved(data.droits || []);
      onClose();
    } catch {
      setErreur(tr("Connexion impossible : rien n'a été enregistré. Réessayez."));
    } finally { setEnvoi(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-xl">
        <h3 className="text-lg font-bold text-gray-900">{tr("🛒 Publier dans Échange")}</h3>
        <p className="text-sm text-gray-600 mt-1">
          {tr("Choisissez les secteurs où")}{" "}<strong>{pro.name}</strong> (<span className="font-mono text-xs">{pro.ownerNumeroH}</span>{tr(") peut publier dans la page Échange.")}
        </p>
        <div className="mt-4 space-y-2">
          {SECTEURS_ECHANGE.map((s) => (
            <label key={s.id} className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer ${choix.includes(s.id) ? "border-emerald-500 bg-emerald-50" : "border-gray-200"}`}>
              <input type="checkbox" checked={choix.includes(s.id)} onChange={() => basculer(s.id)} className="w-4 h-4" />
              <span className="flex-1 text-sm font-medium text-gray-800">{tr(s.label)}</span>
              <span className="text-xs text-gray-500 whitespace-nowrap">{gnf(PRIX_SECTEUR_ECHANGE[s.id])}{tr("/mois")}</span>
              {(() => { const d = droits.find((x) => x.secteur === s.id); return d ? (
                <span className={`text-[11px] font-semibold whitespace-nowrap ${d.paye ? "text-emerald-700" : "text-amber-700"}`}>{d.paye ? (d.essai ? tr("✓ 3 mois gratuits") : tr("✓ payé")) : tr("à payer")}</span>
              ) : null; })()}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          <button type="button" onClick={() => setChoix(SECTEURS_ECHANGE.map((s) => s.id))} className="text-xs font-semibold text-emerald-700 hover:underline">{tr("Tout cocher")}</button>
          <button type="button" onClick={() => setChoix([])} className="text-xs font-semibold text-gray-500 hover:underline">{tr("Tout décocher")}</button>
        </div>
        <p className="text-xs text-gray-600 mt-3 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
          {tr("Chaque secteur est un compte vendeur Échange, payé à son prix")}{" "}<strong>{tr("en plus")}</strong>{" "}{tr("de ses autres comptes.")}
          {choix.length > 0 && <>{" "}{tr("Total Échange :")}{" "}<strong>{gnf(total)}{tr("/mois")}</strong>.</>}{" "}{tr("La personne pourra publier dès le paiement d'un secteur.")}
          <span className="block text-gray-500 mt-1">{tr("Tarifs Afrique ; le double hors d'Afrique.")}</span>
        </p>
        {erreur && <p className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mt-3">{trHors(erreur)}</p>}
        <div className="flex flex-wrap gap-2 mt-5">
          <button type="button" disabled={envoi} onClick={enregistrer}
            className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl">
            {envoi ? tr("Enregistrement…") : choix.length ? tr("Enregistrer") : tr("Retirer le droit")}
          </button>
          <button type="button" onClick={onClose} className="px-4 py-2.5 bg-gray-100 text-sm rounded-xl">{tr("Annuler")}</button>
        </div>
      </div>
    </div>
  );
}
