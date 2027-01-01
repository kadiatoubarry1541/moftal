import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useCallback, useEffect, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5002";
const API = `${API_BASE}/api/emploi-du-temps`;

interface Activite { id: string; jour: number; heureDebut: string; heureFin: string | null; texte: string }

// 0 = lundi … 6 = dimanche (comme le serveur)
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const COURTS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const SEMAINE = -1; // vue « toute la semaine »

const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });
const aujourdhui = () => (new Date().getDay() + 6) % 7;
const maintenant = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const horaire = (a: Activite) => (a.heureFin ? `${a.heureDebut} – ${a.heureFin}` : a.heureDebut);

const FORMULAIRE_VIDE = { heureDebut: "", heureFin: "", texte: "" };

/**
 * Mon emploi du temps 🔒 : ma semaine type, jour par jour et heure par heure.
 * Visible uniquement par son auteur, enregistré en base (/api/emploi-du-temps).
 */
export default function EmploiDuTemps() {
  const { tr } = useTraduction()
  const [activites, setActivites] = useState<Activite[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState("");
  const [jour, setJour] = useState(aujourdhui());
  const [form, setForm] = useState(FORMULAIRE_VIDE);
  const [jours, setJours] = useState<number[]>([aujourdhui()]);
  const [edition, setEdition] = useState<(typeof FORMULAIRE_VIDE & { id: string }) | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [heure, setHeure] = useState(maintenant());

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur("");
    try {
      const res = await fetch(API, { headers: entetes() });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) setActivites(data.activites || []);
      else setErreur(trHors(data.message || "Impossible de charger votre emploi du temps."));
    } catch {
      setErreur(tr("Impossible de charger votre emploi du temps : vérifiez votre connexion."));
    } finally {
      setChargement(false);
    }
  }, [tr]);

  useEffect(() => { charger(); }, [charger]);
  // L'activité « en cours » suit l'heure
  useEffect(() => { const t = setInterval(() => setHeure(maintenant()), 60_000); return () => clearInterval(t); }, []);
  // Changer de jour : l'ajout se fait sur ce jour, sans brouillon d'édition
  useEffect(() => { if (jour !== SEMAINE) setJours([jour]); setEdition(null); }, [jour]);

  /** Envoi au serveur ; l'écran ne change que si le serveur a bien enregistré. */
  const envoyer = async (methode: string, chemin: string, corps?: unknown) => {
    setEnvoi(true);
    try {
      const res = await fetch(API + chemin, { method: methode, headers: entetes(), body: corps ? JSON.stringify(corps) : undefined });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) { setActivites(data.activites || []); return true; }
      alert(trHors(data.message || "L'enregistrement a échoué. Réessayez."));
    } catch {
      alert(tr("L'enregistrement a échoué : vérifiez votre connexion."));
    } finally {
      setEnvoi(false);
    }
    return false;
  };

  const ajouter = async () => {
    if (!form.heureDebut || !form.texte.trim() || !jours.length) return;
    const ok = await envoyer("POST", "", { jours, heureDebut: form.heureDebut, heureFin: form.heureFin || null, texte: form.texte.trim() });
    // La prochaine activité repart du jour affiché
    if (ok) { setForm(FORMULAIRE_VIDE); setJours([jour]); }
  };
  const enregistrerEdition = async () => {
    if (!edition || !edition.heureDebut || !edition.texte.trim()) return;
    const ok = await envoyer("PUT", `/${encodeURIComponent(edition.id)}`, {
      heureDebut: edition.heureDebut, heureFin: edition.heureFin || null, texte: edition.texte.trim(),
    });
    if (ok) setEdition(null);
  };
  const supprimer = async (a: Activite) => {
    if (!confirm(trHors("Supprimer « {texte} » ({jour}) ?", { texte: a.texte, jour: trHors(JOURS[a.jour]) }))) return;
    await envoyer("DELETE", `/${encodeURIComponent(a.id)}`);
  };
  const basculerJour = (j: number) => setJours((l) => (l.includes(j) ? l.filter((x) => x !== j) : [...l, j].sort()));

  if (chargement) return <p className="p-8 text-center text-emerald-600">{tr("Chargement de votre emploi du temps…")}</p>;
  if (erreur) {
    return (
      <div className="p-8 text-center">
        <p className="text-red-600 text-sm mb-3">{trHors(erreur)}</p>
        <button type="button" onClick={charger} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold">{tr("Réessayer")}</button>
      </div>
    );
  }

  const du = (j: number) => activites.filter((a) => a.jour === j);
  const enCours = (a: Activite) => a.jour === aujourdhui() && a.heureDebut <= heure && (a.heureFin ? heure < a.heureFin : false);

  const ligne = (a: Activite, compacte = false) => (
    <li key={a.id} className={`flex items-start gap-3 px-4 py-3 ${enCours(a) ? "bg-emerald-50 dark:bg-emerald-900/30" : ""}`}>
      {edition?.id === a.id ? (
        <div className="flex-1 space-y-2">
          <div className="flex gap-2">
            <input type="time" value={edition.heureDebut} onChange={(e) => setEdition({ ...edition, heureDebut: e.target.value })}
              aria-label={tr("Heure de début")} className="flex-1 min-w-0 rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-2 py-1.5 text-sm" />
            <input type="time" value={edition.heureFin} onChange={(e) => setEdition({ ...edition, heureFin: e.target.value })}
              aria-label={tr("Heure de fin")} className="flex-1 min-w-0 rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-2 py-1.5 text-sm" />
          </div>
          <input type="text" value={edition.texte} maxLength={300} autoFocus onChange={(e) => setEdition({ ...edition, texte: e.target.value })}
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-2 py-1.5 text-sm" />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={enregistrerEdition} disabled={envoi || !edition.heureDebut || !edition.texte.trim()}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50">{tr("Enregistrer")}</button>
            <button type="button" onClick={() => setEdition(null)}
              className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 dark:text-gray-300 text-xs font-semibold">{tr("Annuler")}</button>
          </div>
        </div>
      ) : (
        <>
          <span className={`shrink-0 w-[104px] whitespace-nowrap text-[13px] font-bold ${enCours(a) ? "text-emerald-700 dark:text-emerald-300" : "text-gray-500 dark:text-gray-400"}`}>{horaire(a)}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-gray-800 dark:text-gray-100 break-words">{a.texte}</p>
            {enCours(a) && <p className="text-[11px] font-semibold text-emerald-600">{tr("● En ce moment")}</p>}
          </div>
          {!compacte && (
            <div className="flex flex-wrap gap-1 shrink-0">
              <button type="button" onClick={() => setEdition({ id: a.id, heureDebut: a.heureDebut, heureFin: a.heureFin || "", texte: a.texte })}
                disabled={envoi} className="w-8 h-8 rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label={tr("Modifier")}>✏️</button>
              <button type="button" onClick={() => supprimer(a)} disabled={envoi}
                className="w-8 h-8 rounded-full text-gray-500 hover:bg-red-50 dark:hover:bg-red-900/30" aria-label={tr("Supprimer")}>🗑️</button>
            </div>
          )}
        </>
      )}
    </li>
  );

  return (
    <div className="max-w-3xl mx-auto p-3 space-y-4">
      {/* Jours */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {COURTS.map((c, j) => {
          const actif = jour === j;
          const n = du(j).length;
          return (
            <button key={c} type="button" onClick={() => setJour(j)}
              className={`shrink-0 w-12 py-1.5 rounded-xl border text-center transition-all ${
                actif ? "bg-emerald-600 text-white border-emerald-600 shadow-sm" : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700"}`}>
              <span className="block text-xs font-bold">{tr(c)}</span>
              <span className={`block text-[10px] ${actif ? "text-emerald-100" : "text-gray-400"}`}>{j === aujourdhui() ? tr("auj.") : n || "·"}</span>
            </button>
          );
        })}
        <button type="button" onClick={() => setJour(SEMAINE)}
          className={`shrink-0 px-3 py-1.5 rounded-xl border text-xs font-bold ${
            jour === SEMAINE ? "bg-emerald-600 text-white border-emerald-600" : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700"}`}>
          {tr("🗓️ Semaine")}
        </button>
      </div>

      {jour === SEMAINE ? (
        <div className="space-y-3">
          {JOURS.map((nom, j) => (
            <section key={nom} className="rounded-2xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm overflow-hidden">
              <button type="button" onClick={() => setJour(j)}
                className={`w-full flex items-center gap-2 px-4 py-2.5 font-bold text-left ${j === aujourdhui() ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200" : "bg-gray-50 text-gray-700 dark:bg-gray-900/40 dark:text-gray-200"}`}>
                <span className="flex-1">{nom}{j === aujourdhui() ? tr(" · aujourd'hui") : ""}</span>
                <span className="text-xs font-semibold opacity-70">{du(j).length} ›</span>
              </button>
              {du(j).length === 0
                ? <p className="px-4 py-3 text-sm text-gray-400">{tr("Rien de prévu.")}</p>
                : <ul className="divide-y divide-gray-100 dark:divide-gray-700">{du(j).map((a) => ligne(a, true))}</ul>}
            </section>
          ))}
        </div>
      ) : (
        <>
          <section className="rounded-2xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-gray-700">
              <span className="text-2xl">📅</span>
              <p className="flex-1 font-bold text-lg text-gray-900 dark:text-white">{JOURS[jour]}</p>
              {jour === aujourdhui() && <span className="text-xs font-semibold text-emerald-700 bg-emerald-100 dark:bg-emerald-900/40 dark:text-emerald-200 rounded-full px-2 py-0.5">{tr("Aujourd'hui")}</span>}
            </div>
            {du(jour).length === 0
              ? <p className="px-4 py-4 text-sm text-gray-400">{tr("Rien de prévu ce jour. Ajoutez votre première activité ci-dessous.")}</p>
              : <ul className="divide-y divide-gray-100 dark:divide-gray-700">{du(jour).map((a) => ligne(a))}</ul>}
          </section>

          {/* Ajouter */}
          <form className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-white dark:bg-gray-800 shadow-sm p-4 space-y-3"
            onSubmit={(e) => { e.preventDefault(); ajouter(); }}>
            <p className="font-bold text-gray-900 dark:text-white">{tr("＋ Ajouter une activité")}</p>
            <div className="flex gap-2">
              <label className="flex-1 min-w-0">
                <span className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">{tr("Début")}</span>
                <input type="time" value={form.heureDebut} onChange={(e) => setForm({ ...form, heureDebut: e.target.value })}
                  className="w-full rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-3 py-2 text-sm" />
              </label>
              <label className="flex-1 min-w-0">
                <span className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">{tr("Fin (facultatif)")}</span>
                <input type="time" value={form.heureFin} onChange={(e) => setForm({ ...form, heureFin: e.target.value })}
                  className="w-full rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-3 py-2 text-sm" />
              </label>
            </div>
            <input type="text" value={form.texte} maxLength={300} onChange={(e) => setForm({ ...form, texte: e.target.value })}
              placeholder={tr("Ex. Travail, cours, sport, visite à ma mère…")}
              className="w-full rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white px-3 py-2 text-sm" />
            <div>
              <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">{tr("Quels jours ?")}</p>
              <div className="flex flex-wrap gap-1.5">
                {COURTS.map((c, j) => (
                  <button key={c} type="button" onClick={() => basculerJour(j)}
                    className={`w-11 h-9 rounded-lg border text-xs font-bold ${jours.includes(j) ? "bg-emerald-600 text-white border-emerald-600" : "bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600"}`}>
                    {tr(c)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-3 mt-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <button type="button" onClick={() => setJours([0, 1, 2, 3, 4])}>{tr("Lun → Ven")}</button>
                <button type="button" onClick={() => setJours([0, 1, 2, 3, 4, 5, 6])}>{tr("Tous les jours")}</button>
                <button type="button" onClick={() => setJours([jour])}>{tr("Ce jour seulement")}</button>
              </div>
            </div>
            <button type="submit" disabled={envoi || !form.heureDebut || !form.texte.trim() || !jours.length}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50">
              {envoi ? tr("Enregistrement…") : jours.length > 1 ? trHors("Ajouter sur {a} jours", { a: jours.length }) : tr("Ajouter")}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
