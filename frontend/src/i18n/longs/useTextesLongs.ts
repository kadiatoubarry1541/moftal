import { useCallback, useEffect, useState } from "react";
import { useTraduction } from "../traduction";

type Textes = Record<string, string>;
/** Un fichier par langue. */
export type Chargeurs = Record<string, () => Promise<{ default: Textes }>>;

/**
 * Longs textes d'une seule page (histoires du Récit, réponses du Guide) : leurs traductions
 * ne sont téléchargées qu'à l'ouverture de cette page, dans la langue choisie, et jamais en français.
 * « chargeurs » doit être défini hors du composant.
 */
export function useTextesLongs(chargeurs: Chargeurs, actif = true) {
  const { tr, lang } = useTraduction();
  const [textes, setTextes] = useState<{ lang: string; dico: Textes } | null>(null);
  const pret = textes?.lang === lang;
  useEffect(() => {
    if (!actif || pret || !chargeurs[lang]) return;
    let fini = false;
    // Sans réseau : le français reste affiché
    chargeurs[lang]().then((m) => { if (!fini) setTextes({ lang, dico: m.default }); }).catch(() => {});
    return () => { fini = true; };
  }, [actif, lang, pret, chargeurs]);
  return useCallback((fr: string) => (pret && textes?.dico[fr]) || tr(fr), [textes, pret, tr]);
}
