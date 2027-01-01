import { useCallback, useEffect, useState } from "react";
import { config } from "../config/api";
import { trHors, useTraduction } from "../i18n/traduction";
import BoutonRetour from "../components/BoutonRetour";
import { CarteAvis, type Avis } from "../components/AvisVerifies";

type AvisAdmin = Avis & { etablissement: string | null };

/** Tous les avis publiés : l'administration retire ceux qui sont injurieux. */
export default function AdminAvis() {
  const { tr } = useTraduction();
  const [liste, setListe] = useState<AvisAdmin[] | null>(null);
  const [suite, setSuite] = useState(false);
  const [recherche, setRecherche] = useState("");
  const [erreur, setErreur] = useState("");

  const lire = useCallback(async (q: string, avant?: number) => {
    const r = await fetch(`${config.API_BASE_URL}/avis/admin?q=${encodeURIComponent(q)}${avant ? `&avant=${avant}` : ""}`, { headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) throw new Error(d.message || "Les avis n'ont pas pu être chargés. Réessayez.");
    return d as { avis: AvisAdmin[]; suite: boolean };
  }, []);

  useEffect(() => {
    let actif = true;
    const t = setTimeout(() => {
      lire(recherche)
        .then(d => { if (actif) { setListe(d.avis); setSuite(d.suite); setErreur(""); } })
        .catch((e: Error) => { if (actif) setErreur(trHors(e.message)); });
    }, recherche ? 400 : 0);
    return () => { actif = false; clearTimeout(t); };
  }, [lire, recherche]);

  const voirPlus = () => lire(recherche, liste?.at(-1)?.id)
    .then(d => { setListe(l => [...(l || []), ...d.avis]); setSuite(d.suite); })
    .catch((e: Error) => setErreur(trHors(e.message)));

  return (
    <div className="max-w-3xl mx-auto px-4 py-5">
      <BoutonRetour />
      <h1 className="text-2xl font-extrabold mt-4 text-gray-900 dark:text-white">⭐ {tr("Avis clients")}</h1>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">{tr("Retirez seulement les avis injurieux : un client mécontent a le droit de le dire.")}</p>
      <input type="search" value={recherche} onChange={e => setRecherche(e.target.value)} placeholder={tr("Chercher un établissement, un client ou un mot")}
        aria-label={tr("Chercher un établissement, un client ou un mot")} className="w-full mb-4 rounded-xl border border-gray-300 bg-white text-gray-900 px-4 py-3 text-base" />
      {erreur && <p role="alert" className="text-sm font-semibold text-red-600 mb-3">{erreur}</p>}
      {!liste && !erreur && <p className="text-sm text-gray-500">{tr("Chargement…")}</p>}
      {liste?.length === 0 && <p className="text-sm text-gray-500">{tr("Aucun avis ici.")}</p>}
      <div className="grid gap-3">
        {(liste || []).map(a => <CarteAvis key={a.id} a={a} titre={a.etablissement} onRetire={() => setListe(l => (l || []).filter(x => x.id !== a.id))} />)}
      </div>
      {suite && <button type="button" onClick={voirPlus} className="mt-4 w-full py-3 rounded-xl bg-gray-200 text-gray-800 font-bold text-sm">{tr("Voir les autres avis")}</button>}
    </div>
  );
}
