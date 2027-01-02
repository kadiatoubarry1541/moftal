import { useTraduction } from "../i18n/traduction";
import { nomDuJour, type JourLibre } from "../utils/creneaux";

/** Le client touche un jour, puis une heure vraiment libre. */
export default function ChoixCreneau({ jours, jour, heure, onChoix }: { jours: JourLibre[]; jour: string; heure: string; onChoix: (jour: string, heure: string) => void }) {
  const { tr } = useTraduction();
  const ouvert = jours.find(j => j.jour === jour) || jours[0];
  if (!ouvert) return <p className="text-sm text-gray-600 dark:text-gray-300">{tr("Aucune heure libre dans les 30 prochains jours.")}</p>;
  const choisi = "bg-blue-600 border-blue-600 text-white";
  const libre = "bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100";
  return (
    <div>
      <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{tr("Jour *")}</p>
      <div className="flex gap-2 overflow-x-auto pb-2">
        {jours.map(j => (
          <button key={j.jour} type="button" aria-pressed={j.jour === ouvert.jour} onClick={() => onChoix(j.jour, "")}
            className={`shrink-0 min-h-[44px] px-3 py-2 rounded-lg border text-sm font-semibold ${j.jour === ouvert.jour ? choisi : libre}`}>
            {nomDuJour(j.jour, true)}
          </button>
        ))}
      </div>
      <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mt-3 mb-1">{tr("Heures libres")} — {nomDuJour(ouvert.jour)}</p>
      <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
        {ouvert.heures.map(h => (
          <button key={h} type="button" aria-pressed={jour === ouvert.jour && heure === h} onClick={() => onChoix(ouvert.jour, h)}
            className={`min-h-[44px] rounded-lg border text-sm font-bold ${jour === ouvert.jour && heure === h ? choisi : libre}`}>{h}</button>
        ))}
      </div>
    </div>
  );
}
