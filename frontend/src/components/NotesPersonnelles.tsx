import { trHors, localeDate } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useCallback, useEffect, useMemo, useState } from "react";
import BudgetPersonnel from "./BudgetPersonnel";
import EmploiDuTemps from "./EmploiDuTemps";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5002";

type Bloc = "a_faire" | "a_eviter";
interface Note { id: string; rubrique: string; bloc: Bloc; texte: string; fait: boolean; createdAt: string }
interface Rubrique { id: string; icone: string; titre: string; sousTitre: string }

const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

const rubriquesPour = (genre?: string): Rubrique[] => [
  { id: "securite", icone: "🛡️", titre: "Ma sécurité personnelle", sousTitre: "Mon corps, ma santé, ma protection" },
  genre === "FEMME"
    ? { id: "conjoint", icone: "🤵", titre: "Mon mari", sousTitre: "Pour mon mari" }
    : { id: "conjoint", icone: "👰", titre: "Ma femme", sousTitre: "Pour ma femme" },
  { id: "mere", icone: "👩", titre: "Ma mère", sousTitre: "Pour ma mère" },
  { id: "pere", icone: "👨", titre: "Mon père", sousTitre: "Pour mon père" },
  { id: "soeurs", icone: "👭", titre: "Mes sœurs", sousTitre: "Pour mes sœurs" },
  { id: "freres", icone: "👬", titre: "Mes frères", sousTitre: "Pour mes frères" },
  { id: "famille", icone: "🏠", titre: "Ma famille", sousTitre: "Pour toute ma famille" },
];

const BLOCS: { id: Bloc; titre: string; icone: string; vide: string; cadre: string; entete: string; bouton: string }[] = [
  {
    id: "a_faire", titre: "À faire", icone: "✅", vide: "Rien encore. Écrivez ce qu'il faut faire.",
    cadre: "border-emerald-200 dark:border-emerald-900/50", entete: "bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200",
    bouton: "bg-emerald-600 hover:bg-emerald-700",
  },
  {
    id: "a_eviter", titre: "À ne jamais faire", icone: "⛔", vide: "Rien encore. Écrivez ce qu'il ne faut jamais faire.",
    cadre: "border-red-200 dark:border-red-900/50", entete: "bg-red-50 text-red-800 dark:bg-red-900/30 dark:text-red-200",
    bouton: "bg-red-600 hover:bg-red-700",
  },
];

const dateCourte = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString(localeDate(), { day: "numeric", month: "short", year: "numeric" });
};

/**
 * Mes notes personnelles 🔒 (Noyau → carte « Moi ») : visibles uniquement par
 * leur auteur. Chaque rubrique a deux blocs : « À faire » et « À ne jamais
 * faire ». Tout est enregistré dans la base (/api/notes-personnelles).
 * Onglet « Ma semaine » : mon emploi du temps (EmploiDuTemps).
 * Onglet « Mon budget » : le revenu partagé en parts (BudgetPersonnel).
 */
export default function NotesPersonnelles({ onClose, genre }: { onClose: () => void; genre?: string }) {
  const { tr } = useTraduction()
  const rubriques = useMemo(() => rubriquesPour(genre), [genre]);
  const [rubriqueActive, setRubriqueActive] = useState(rubriques[0].id);
  const [notes, setNotes] = useState<Note[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState("");
  const [brouillons, setBrouillons] = useState<Record<Bloc, string>>({ a_faire: "", a_eviter: "" });
  const [envoi, setEnvoi] = useState<Bloc | null>(null);
  const [edition, setEdition] = useState<{ id: string; texte: string } | null>(null);
  const [occupee, setOccupee] = useState<string | null>(null);
  const [vue, setVue] = useState<"notes" | "semaine" | "budget">("notes");

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur("");
    try {
      const res = await fetch(`${API_BASE}/api/notes-personnelles`, { headers: entetes() });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) setNotes(data.notes || []);
      else setErreur(trHors(data.message || "Impossible de charger vos notes."));
    } catch {
      setErreur(tr("Impossible de charger vos notes : vérifiez votre connexion."));
    } finally {
      setChargement(false);
    }
  }, [tr]);

  useEffect(() => { charger(); }, [charger]);

  // Changer de rubrique : on repart de brouillons vides
  useEffect(() => { setBrouillons({ a_faire: "", a_eviter: "" }); setEdition(null); }, [rubriqueActive]);

  const compte = (rubrique: string) => notes.filter((n) => n.rubrique === rubrique).length;

  const ajouter = async (bloc: Bloc) => {
    const texte = brouillons[bloc].trim();
    if (!texte || envoi) return;
    setEnvoi(bloc);
    try {
      const res = await fetch(`${API_BASE}/api/notes-personnelles`, {
        method: "POST", headers: entetes(), body: JSON.stringify({ rubrique: rubriqueActive, bloc, texte }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setNotes((l) => [...l, data.note]);
        setBrouillons((b) => ({ ...b, [bloc]: "" }));
      } else alert(trHors(data.message || "La note n'a pas été enregistrée. Réessayez."));
    } catch {
      alert(tr("La note n'a pas été enregistrée : vérifiez votre connexion."));
    } finally {
      setEnvoi(null);
    }
  };

  const modifier = async (id: string, champs: { texte?: string; fait?: boolean }) => {
    setOccupee(id);
    try {
      const res = await fetch(`${API_BASE}/api/notes-personnelles/${id}`, {
        method: "PUT", headers: entetes(), body: JSON.stringify(champs),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setNotes((l) => l.map((n) => (n.id === id ? data.note : n)));
        return true;
      }
      alert(trHors(data.message || "La modification n'a pas été enregistrée. Réessayez."));
    } catch {
      alert(tr("La modification n'a pas été enregistrée : vérifiez votre connexion."));
    } finally {
      setOccupee(null);
    }
    return false;
  };

  const supprimer = async (id: string) => {
    if (!confirm(tr("Supprimer cette note ? C'est définitif."))) return;
    setOccupee(id);
    try {
      const res = await fetch(`${API_BASE}/api/notes-personnelles/${id}`, { method: "DELETE", headers: entetes() });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) setNotes((l) => l.filter((n) => n.id !== id));
      else alert(trHors(data.message || "La note n'a pas été supprimée. Réessayez."));
    } catch {
      alert(tr("La note n'a pas été supprimée : vérifiez votre connexion."));
    } finally {
      setOccupee(null);
    }
  };

  const enregistrerEdition = async () => {
    if (!edition) return;
    const texte = edition.texte.trim();
    if (!texte) return;
    if (await modifier(edition.id, { texte })) setEdition(null);
  };

  const rubrique = rubriques.find((r) => r.id === rubriqueActive) || rubriques[0];

  return (
    <div className="fixed inset-0 z-50 bg-white dark:bg-gray-900 flex flex-col">
      <div className="flex items-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-700 text-white px-3 py-3 shadow flex-shrink-0"
        style={{ paddingTop: "max(12px, env(safe-area-inset-top))" }}>
        <button type="button" onClick={onClose} className="text-3xl leading-none px-2" aria-label={tr("Retour au Noyau")}>‹</button>
        <div className="min-w-0 flex-1">
          <p className="font-bold truncate">{tr("🔒 Mes notes personnelles")}</p>
          <p className="text-xs text-emerald-100">{tr("Visible uniquement par vous")}</p>
        </div>
      </div>

      {/* Mes notes · Mon budget */}
      <div className="grid grid-cols-3 gap-1 p-1 mx-3 mt-2 rounded-xl bg-gray-100 dark:bg-gray-800 flex-shrink-0">
        {([["notes", "📝 Notes"], ["semaine", "📅 Ma semaine"], ["budget", "💰 Budget"]] as const).map(([id, titre]) => (
          <button key={id} type="button" onClick={() => setVue(id)}
            className={`h-9 rounded-lg text-sm font-semibold transition-all ${
              vue === id ? "bg-white dark:bg-gray-700 text-emerald-700 dark:text-emerald-300 shadow-sm" : "text-gray-500 dark:text-gray-400"}`}>
            {titre}
          </button>
        ))}
      </div>

      {vue === "budget" ? (
        <div className="flex-1 overflow-y-auto"><BudgetPersonnel /></div>
      ) : vue === "semaine" ? (
        <div className="flex-1 overflow-y-auto"><EmploiDuTemps /></div>
      ) : (<>
      {/* Rubriques */}
      <div className="flex gap-2 overflow-x-auto px-3 py-2 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
        {rubriques.map((r) => {
          const n = compte(r.id);
          const active = r.id === rubriqueActive;
          return (
            <button key={r.id} type="button" onClick={() => setRubriqueActive(r.id)}
              className={`shrink-0 flex items-center gap-1.5 h-9 px-3 rounded-full border text-sm font-semibold transition-all ${
                active ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                  : "bg-white text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700 active:bg-gray-50"}`}>
              <span>{r.icone}</span>
              <span className="whitespace-nowrap">{tr(r.titre)}</span>
              {n > 0 && (
                <span className={`min-w-[20px] h-5 px-1 rounded-full text-[11px] flex items-center justify-center ${
                  active ? "bg-white/25" : "bg-emerald-100 text-emerald-700"}`}>{n}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto">
        {chargement ? (
          <p className="p-8 text-center text-emerald-600">{tr("Chargement de vos notes…")}</p>
        ) : erreur ? (
          <div className="p-8 text-center">
            <p className="text-red-600 text-sm mb-3">{trHors(erreur)}</p>
            <button type="button" onClick={charger} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold">{tr("Réessayer")}</button>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto p-3 space-y-4">
            <div className="flex items-center gap-3 px-1">
              <span className="text-4xl">{rubrique.icone}</span>
              <div>
                <p className="font-bold text-lg text-gray-900 dark:text-white">{tr(rubrique.titre)}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{tr(rubrique.sousTitre)}</p>
              </div>
            </div>

            {BLOCS.map((b) => {
              const liste = notes.filter((n) => n.rubrique === rubriqueActive && n.bloc === b.id);
              return (
                <section key={b.id} className={`rounded-2xl border bg-white dark:bg-gray-800 shadow-sm overflow-hidden ${b.cadre}`}>
                  <div className={`flex items-center gap-2 px-4 py-2.5 font-bold ${b.entete}`}>
                    <span>{b.icone}</span>
                    <span className="flex-1">{tr(b.titre)}</span>
                    <span className="text-xs font-semibold opacity-70">{liste.length}</span>
                  </div>

                  {liste.length === 0 ? (
                    <p className="px-4 py-4 text-sm text-gray-400">{tr(b.vide)}</p>
                  ) : (
                    <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                      {liste.map((n) => (
                        <li key={n.id} className={`flex items-start gap-3 px-4 py-3 ${occupee === n.id ? "opacity-50" : ""}`}>
                          <input type="checkbox" checked={n.fait} disabled={occupee === n.id}
                            onChange={() => modifier(n.id, { fait: !n.fait })}
                            className="mt-1 h-5 w-5 accent-emerald-600 shrink-0" aria-label={tr("Marquer comme fait")} />
                          <div className="min-w-0 flex-1">
                            {edition?.id === n.id ? (
                              <div className="space-y-2">
                                <textarea value={edition.texte} rows={3} autoFocus maxLength={2000}
                                  onChange={(e) => setEdition({ id: n.id, texte: e.target.value })}
                                  className="w-full rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-900 dark:text-white p-2 text-sm" />
                                <div className="flex flex-wrap gap-2">
                                  <button type="button" onClick={enregistrerEdition} disabled={!edition.texte.trim() || occupee === n.id}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50">{tr("Enregistrer")}</button>
                                  <button type="button" onClick={() => setEdition(null)}
                                    className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 dark:text-gray-300 text-xs font-semibold">{tr("Annuler")}</button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p className={`text-sm whitespace-pre-wrap break-words ${n.fait ? "line-through text-gray-400" : "text-gray-800 dark:text-gray-100"}`}>{n.texte}</p>
                                <p className="text-[11px] text-gray-400 mt-0.5">{dateCourte(n.createdAt)}</p>
                              </>
                            )}
                          </div>
                          {edition?.id !== n.id && (
                            <div className="flex flex-wrap gap-1 shrink-0">
                              <button type="button" onClick={() => setEdition({ id: n.id, texte: n.texte })} disabled={occupee === n.id}
                                className="w-8 h-8 rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label={tr("Modifier")}>✏️</button>
                              <button type="button" onClick={() => supprimer(n.id)} disabled={occupee === n.id}
                                className="w-8 h-8 rounded-full text-gray-500 hover:bg-red-50 dark:hover:bg-red-900/30" aria-label={tr("Supprimer")}>🗑️</button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  <form className="flex gap-2 p-3 border-t border-gray-100 dark:border-gray-700"
                    onSubmit={(e) => { e.preventDefault(); ajouter(b.id); }}>
                    <input type="text" value={brouillons[b.id]} maxLength={2000}
                      onChange={(e) => setBrouillons((x) => ({ ...x, [b.id]: e.target.value }))}
                      placeholder={b.id === "a_faire" ? tr("Écrire une chose à faire…") : tr("Écrire une chose à ne jamais faire…")}
                      className="min-w-0 flex-1 rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-3 py-2 text-sm" />
                    <button type="submit" disabled={!brouillons[b.id].trim() || envoi !== null}
                      className={`shrink-0 px-4 py-2 rounded-xl text-white text-sm font-semibold disabled:opacity-50 ${b.bouton}`}>
                      {envoi === b.id ? "…" : tr("＋ Ajouter")}
                    </button>
                  </form>
                </section>
              );
            })}
          </div>
        )}
      </div>
      </>)}
    </div>
  );
}
