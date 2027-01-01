import { useCallback, useEffect, useState } from "react";
import { useTraduction } from "../traduction";
import type { Lot } from "../lots/type";

const RANG: Record<string, number> = { en: 0, ar: 1, man: 2, pul: 3 };

/**
 * Longs textes d'une seule page (histoires du Récit, réponses du Guide) : leurs traductions
 * ne sont téléchargées qu'à l'ouverture de cette page, et jamais en français.
 * « charger » doit être défini hors du composant.
 */
export function useTextesLongs(charger: () => Promise<{ default: Lot }>, actif = true) {
  const { tr, lang } = useTraduction();
  const [textes, setTextes] = useState<Lot | null>(null);
  useEffect(() => {
    if (!actif || lang === "fr" || textes) return;
    let fini = false;
    // Sans réseau : le français reste affiché
    charger().then((m) => { if (!fini) setTextes(m.default); }).catch(() => {});
    return () => { fini = true; };
  }, [actif, lang, textes, charger]);
  return useCallback((fr: string) => textes?.[fr]?.[RANG[lang]] || tr(fr), [textes, lang, tr]);
}
