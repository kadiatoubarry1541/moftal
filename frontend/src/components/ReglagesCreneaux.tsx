import { useEffect, useState } from "react";
import { trHors, useTraduction } from "../i18n/traduction";
import { API_RDV, nomDuJour } from "../utils/creneaux";

type Plage = [string, string];
interface Reglages { actif: boolean; duree: number; places: number; semaine: Record<string, Plage[]>; fermes: string[] }

const JOURS: [string, string][] = [["1", "Lundi"], ["2", "Mardi"], ["3", "Mercredi"], ["4", "Jeudi"], ["5", "Vendredi"], ["6", "Samedi"], ["0", "Dimanche"]];
const DUREES = [15, 20, 30, 45, 60, 90, 120];
const JOURNEE: Plage[] = [["08:00", "13:00"], ["14:00", "18:00"]];
// Proposé au départ : du lundi au vendredi. Rien n'est publié avant « Enregistrer ».
const DEPART: Reglages = { actif: false, duree: 30, places: 1, semaine: Object.fromEntries(["1", "2", "3", "4", "5"].map(j => [j, JOURNEE])), fermes: [] };

/** Le pro règle ses heures : ses clients choisissent ensuite une heure vraiment libre. */
export default function ReglagesCreneaux({ proId, bouton, replie = false }: { proId: string; bouton: string; replie?: boolean }) {
  const { tr } = useTraduction();
  const [r, setR] = useState<Reglages | null>(null);
  const [possible, setPossible] = useState(!replie);
  const [ouvert, setOuvert] = useState(!replie);
  const [ferme, setFerme] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const entetes = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}` });

  useEffect(() => {
    fetch(`${API_RDV}/reglages/${proId}`, { headers: entetes() }).then(x => x.json())
      .then(d => {
        if (!d.success) throw new Error(d.message);
        setPossible(d.possible);
        setR(d.reglages || DEPART);
      })
      .catch(() => setMessage({ ok: false, texte: trHors("Vos heures n'ont pas pu être chargées. Réessayez.") }));
  }, [proId]);

  if (!possible) return null;
  if (!ouvert) return (
    <button type="button" onClick={() => setOuvert(true)} className={`w-full min-h-[46px] rounded-xl text-white font-bold text-sm ${bouton}`}>🕒 {tr("Mes heures libres")}</button>
  );
  const change = (x: Partial<Reglages>) => { setR(a => a && { ...a, ...x }); setMessage(null); };
  const plages = (jour: string, liste: Plage[]) => {
    const semaine = { ...r!.semaine };
    if (liste.length) semaine[jour] = liste; else delete semaine[jour];
    change({ semaine });
  };
  const enregistrer = async (reglages: Reglages) => {
    setEnvoi(true); setMessage(null);
    try {
      const rep = await fetch(`${API_RDV}/reglages/${proId}`, { method: "PUT", headers: entetes(), body: JSON.stringify(reglages) });
      const d = await rep.json().catch(() => ({}));
      if (!rep.ok || !d.success) { setMessage({ ok: false, texte: trHors(d.message || "Vos heures n'ont pas été enregistrées. Réessayez.") }); return; }
      setR(d.reglages);
      setMessage({ ok: true, texte: d.reglages.actif ? tr("C'est enregistré : vos clients voient vos heures libres.") : tr("C'est enregistré : vos clients vous envoient une demande, comme avant.") });
    } catch { setMessage({ ok: false, texte: tr("Vos heures n'ont pas été enregistrées. Réessayez.") }); }
    finally { setEnvoi(false); }
  };

  const champ = "min-h-[44px] px-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 text-sm";
  return (
    <section className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ring-gray-200 dark:ring-gray-700 p-5 mb-4 text-gray-900 dark:text-gray-100">
      <h2 className="font-bold text-base">🕒 {tr("Mes heures libres")}</h2>
      <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{tr("Vos clients choisissent une heure vraiment libre. Le rendez-vous est confirmé tout de suite, et vous êtes prévenu.")}</p>
      {r && (
        <>
          <label className="flex items-center gap-3 min-h-[44px] mt-3 font-semibold text-sm cursor-pointer">
            <input type="checkbox" checked={r.actif} onChange={e => change({ actif: e.target.checked })} className="w-5 h-5 accent-green-600 shrink-0" />
            {tr("Mes clients réservent eux-mêmes")}
          </label>
          {r.actif && (
            <div className="mt-2 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-sm font-medium">{tr("Durée d'un rendez-vous")}
                  <select value={r.duree} onChange={e => change({ duree: +e.target.value })} className={`${champ} w-full mt-1`}>
                    {DUREES.map(d => <option key={d} value={d}>{tr("{n} minutes", { n: d })}</option>)}
                  </select>
                </label>
                <label className="text-sm font-medium">{tr("Clients en même temps")}
                  <select value={r.places} onChange={e => change({ places: +e.target.value })} className={`${champ} w-full mt-1`}>
                    {Array.from({ length: 20 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              </div>
              <div className="divide-y divide-gray-200 dark:divide-gray-700">
                {JOURS.map(([j, nom]) => {
                  const liste = r.semaine[j] || [];
                  const heure = (i: number, k: 0 | 1, v: string) => plages(j, liste.map((p, x) => (x === i ? (k ? [p[0], v] : [v, p[1]]) : p)));
                  return (
                    <div key={j} className="py-2">
                      <label className="flex items-center gap-3 min-h-[44px] text-sm font-semibold cursor-pointer">
                        <input type="checkbox" checked={liste.length > 0} onChange={e => plages(j, e.target.checked ? JOURNEE : [])} className="w-5 h-5 accent-green-600 shrink-0" />
                        {tr(nom)}{!liste.length && <span className="font-normal text-gray-500 dark:text-gray-400">{tr("Fermé")}</span>}
                      </label>
                      {liste.map((p, i) => (
                        <div key={i} className="flex items-center gap-2 mt-1">
                          <input type="time" value={p[0]} onChange={e => heure(i, 0, e.target.value)} aria-label={`${tr(nom)} — ${tr("début")}`} className={`${champ} flex-1 min-w-0`} />
                          <span>–</span>
                          <input type="time" value={p[1]} onChange={e => heure(i, 1, e.target.value)} aria-label={`${tr(nom)} — ${tr("fin")}`} className={`${champ} flex-1 min-w-0`} />
                          <button type="button" onClick={() => plages(j, liste.filter((_, x) => x !== i))} aria-label={tr("Retirer ces heures")} className="w-11 h-11 shrink-0 rounded-lg text-red-600">✕</button>
                        </div>
                      ))}
                      {liste.length === 1 && <button type="button" onClick={() => plages(j, [...liste, ["14:00", "18:00"]])} className="min-h-[44px] text-sm font-semibold text-blue-700 dark:text-blue-300">＋ {tr("Ajouter des heures")}</button>}
                    </div>
                  );
                })}
              </div>
              <div>
                <p className="text-sm font-medium">{tr("Jours où vous êtes absent (fête, voyage…)")}</p>
                <div className="flex gap-2 mt-1">
                  <input type="date" value={ferme} min={new Date().toISOString().slice(0, 10)} onChange={e => setFerme(e.target.value)} aria-label={tr("Jour d'absence")} className={`${champ} flex-1 min-w-0`} />
                  <button type="button" disabled={!ferme} onClick={() => { change({ fermes: [...new Set([...r.fermes, ferme])].sort() }); setFerme(""); }} className="min-h-[44px] px-4 rounded-lg bg-gray-200 dark:bg-gray-600 text-sm font-semibold disabled:opacity-50">{tr("Ajouter")}</button>
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {r.fermes.map(f => (
                    <button key={f} type="button" onClick={() => change({ fermes: r.fermes.filter(x => x !== f) })} className="min-h-[40px] px-3 rounded-full bg-gray-100 dark:bg-gray-700 text-sm">{nomDuJour(f)} ✕</button>
                  ))}
                </div>
              </div>
            </div>
          )}
          <button type="button" disabled={envoi} onClick={() => enregistrer(r)} className={`mt-4 w-full min-h-[46px] rounded-xl text-white font-bold text-sm disabled:opacity-60 ${bouton}`}>
            {envoi ? tr("Envoi…") : tr("Enregistrer mes heures")}
          </button>
        </>
      )}
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 text-sm font-semibold ${message.ok ? "text-green-700 dark:text-green-300" : "text-red-600 dark:text-red-400"}`}>{message.texte}</p>}
    </section>
  );
}
